import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { track } from "@/analytics";
import type { CheckoutPaymentKind } from "@/analytics/events";
import { isApiError } from "@/api/errors";
import { queryKeys } from "@/hooks/queryKeys";
import { useAuthUser, useAuthUserProfile } from "@/hooks/useAuth";
import { checkoutService } from "@/services/checkout.service";
import type { AdminEventDetail } from "@/services/events.service";
import { onlyDigits } from "@/utils/mask";
import { isValidCpf } from "@/utils/cpf";
import type {
  AttendeeInput,
  CheckoutOrderData,
  CreatePurchasePayload,
  CustomFieldAnswerInput,
  PaymentMethod,
  PurchaseQuote,
  TicketLotSelectionInput,
  ValidateCouponResult,
} from "@/features/checkout/types";

export type CheckoutStep = "checkout" | "pix" | "success";

const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 30 * 60 * 1000;
const ORDER_TERMINAL_FAILURE_STATUSES = ["CANCELED", "EXPIRED"];
const PIX_EXPIRES_IN_MINUTES = 30;

interface ViaCepAddress {
  logradouro: string;
  bairro: string;
  localidade: string;
  uf: string;
  erro?: boolean;
}

function generateIdempotencyKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export interface AdditionalAttendee {
  sameAsBuyer: boolean;
  name: string;
  cpf: string;
  phone: string;
  customFieldValues: Record<string, string>;
}

export interface SuccessTicket {
  id: string;
  qrCode: string;
  attendeeName: string;
  lotName: string;
}

export function useCheckout(
  event: AdminEventDetail | undefined,
  selection: Record<string, number>,
  options: { initialCouponCode?: string } = {},
) {
  const authUser = useAuthUser();
  const authProfile = useAuthUserProfile();

  const ticketLotsPayload: TicketLotSelectionInput[] = useMemo(
    () =>
      Object.entries(selection)
        .filter(([, qty]) => qty > 0)
        .map(([ticketLotId, quantity]) => ({ ticketLotId, quantity })),
    [selection],
  );

  const totalQuantity = useMemo(
    () => ticketLotsPayload.reduce((sum, item) => sum + item.quantity, 0),
    [ticketLotsPayload],
  );

  // ── Cupom ────────────────────────────────────────────────────────────────
  const [couponCode, setCouponCode] = useState<string | undefined>(undefined);
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);

  // ── Cotação ──────────────────────────────────────────────────────────────
  const {
    data: quote,
    isLoading: quoteLoading,
    error: quoteError,
  } = useQuery<PurchaseQuote>({
    queryKey: queryKeys.checkout.quote(event?.id ?? "", selection, couponCode),
    queryFn: () => checkoutService.getQuote(event!.id, ticketLotsPayload, couponCode),
    enabled: !!event?.id && ticketLotsPayload.length > 0,
  });

  /**
   * Valida o cupom para os ingressos escolhidos. Cupom de um ingresso só: refaz informando
   * o ingresso e a quantidade dele no carrinho (o backend exige o lote para esse tipo).
   */
  const validateForSelection = useCallback(
    async (code: string, grossAmountCents: number): Promise<ValidateCouponResult> => {
      if (!event) throw new Error("Evento não carregado");
      const first = await checkoutService.validateCoupon(event.id, code, grossAmountCents);
      const lotId = first.ticketLotId;
      if (!first.valid && first.error === "COUPON_NOT_APPLICABLE_TO_TICKET_LOT" && lotId && (selection[lotId] ?? 0) > 0) {
        return checkoutService.validateCoupon(event.id, code, grossAmountCents, lotId, selection[lotId]);
      }
      return first;
    },
    [event, selection],
  );

  const applyCoupon = useCallback(async () => {
    if (!event || !couponInput.trim() || !quote) return;
    setIsValidatingCoupon(true);
    setCouponError(null);
    try {
      const result = await validateForSelection(couponInput.trim(), quote.grossAmountCents);
      if (!result.valid) {
        setCouponError(result.message || "Cupom inválido.");
        return;
      }
      setCouponCode(couponInput.trim());
    } catch (err) {
      setCouponError(isApiError(err) ? err.message : "Não foi possível validar o cupom.");
    } finally {
      setIsValidatingCoupon(false);
    }
  }, [event, couponInput, quote, validateForSelection]);

  const removeCoupon = useCallback(() => {
    setCouponCode(undefined);
    setCouponInput("");
    setCouponError(null);
  }, []);

  // Cupom do link do evento (?cupom=): aplica uma vez, assim que o resumo carrega. Se não
  // valer, deixa o código no campo com o motivo, para o cliente ver o que aconteceu.
  const initialCouponTried = useRef(false);
  useEffect(() => {
    const code = options.initialCouponCode;
    if (!code || initialCouponTried.current || !event || !quote || couponCode) return;
    initialCouponTried.current = true;
    setCouponInput(code);
    setIsValidatingCoupon(true);
    validateForSelection(code, quote.grossAmountCents)
      .then((result) => {
        if (result.valid) setCouponCode(code);
        else setCouponError(result.message || "Cupom inválido.");
      })
      .catch((err) => setCouponError(isApiError(err) ? err.message : "Não foi possível validar o cupom."))
      .finally(() => setIsValidatingCoupon(false));
  }, [options.initialCouponCode, event, quote, couponCode, validateForSelection]);

  // ── Termos ───────────────────────────────────────────────────────────────
  const requiresTermsAcceptance = useMemo(
    () => !!event?.policies.hasTerms && (event?.eventTerms ?? []).some((term) => term.required),
    [event],
  );
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // ── Dados do comprador ───────────────────────────────────────────────────
  const buyerEmail = authUser?.email ?? "";
  const [buyerName, setBuyerName] = useState(authUser?.name ?? "");
  const [buyerCpf, setBuyerCpf] = useState(authProfile?.cpf ?? "");
  const [buyerPhone, setBuyerPhone] = useState(authProfile?.phone ?? "");

  useEffect(() => {
    if (authUser?.name) setBuyerName((prev) => prev || authUser.name);
  }, [authUser?.name]);
  useEffect(() => {
    if (authProfile?.cpf) setBuyerCpf((prev) => prev || authProfile.cpf);
  }, [authProfile?.cpf]);
  useEffect(() => {
    if (authProfile?.phone) setBuyerPhone((prev) => prev || authProfile.phone);
  }, [authProfile?.phone]);

  // ── Campos customizados ──────────────────────────────────────────────────
  const hasCustomFields = (event?.customFields.length ?? 0) > 0;
  const attendeeDataStrategy = event?.settings.attendeeDataStrategy ?? "OPTIONAL_AFTER_PAYMENT";
  const perAttendeeCustomFields =
    hasCustomFields && attendeeDataStrategy === "REQUIRED_BEFORE_PAYMENT" && totalQuantity > 1;

  const [sharedCustomFieldValues, setSharedCustomFieldValues] = useState<Record<string, string>>({});

  const relevantCustomFields = useMemo(() => {
    if (!event) return [];
    const selectedLotIds = new Set(ticketLotsPayload.map((item) => item.ticketLotId));
    return event.customFields.filter(
      (field) => field.ticketLotIds.length === 0 || field.ticketLotIds.some((id) => selectedLotIds.has(id)),
    );
  }, [event, ticketLotsPayload]);

  const filterCustomFieldsForLot = useCallback(
    (ticketLotId: string) =>
      relevantCustomFields.filter(
        (field) => field.ticketLotIds.length === 0 || field.ticketLotIds.includes(ticketLotId),
      ),
    [relevantCustomFields],
  );

  const areRequiredCustomFieldsFilled = useMemo(() => {
    if (!hasCustomFields || perAttendeeCustomFields) return true;
    return relevantCustomFields
      .filter((field) => field.required)
      .every((field) => (sharedCustomFieldValues[field.key] ?? "").trim().length > 0);
  }, [hasCustomFields, perAttendeeCustomFields, relevantCustomFields, sharedCustomFieldValues]);

  // ── Participantes adicionais (quando exigido antes do pagamento) ────────
  const additionalAttendeeCount =
    attendeeDataStrategy === "REQUIRED_BEFORE_PAYMENT" && totalQuantity > 1 ? totalQuantity - 1 : 0;

  const [additionalAttendees, setAdditionalAttendees] = useState<AdditionalAttendee[]>([]);

  useEffect(() => {
    setAdditionalAttendees((prev) => {
      const next: AdditionalAttendee[] = [];
      for (let i = 0; i < additionalAttendeeCount; i++) {
        next.push(
          prev[i] ?? { sameAsBuyer: true, name: "", cpf: "", phone: "", customFieldValues: {} },
        );
      }
      return next;
    });
  }, [additionalAttendeeCount]);

  const updateAdditionalAttendee = useCallback((index: number, patch: Partial<AdditionalAttendee>) => {
    setAdditionalAttendees((prev) =>
      prev.map((attendee, i) => (i === index ? { ...attendee, ...patch } : attendee)),
    );
  }, []);

  const isAdditionalAttendeeValid = useCallback(
    (attendee: AdditionalAttendee, lotId: string) => {
      if (attendee.sameAsBuyer) return true;
      const fieldsForLot = filterCustomFieldsForLot(lotId).filter((field) => field.required);
      const customFieldsOk = fieldsForLot.every(
        (field) => (attendee.customFieldValues[field.key] ?? "").trim().length > 0,
      );
      return (
        attendee.name.trim().length >= 3 &&
        onlyDigits(attendee.cpf).length === 11 &&
        onlyDigits(attendee.phone).length >= 10 &&
        customFieldsOk
      );
    },
    [filterCustomFieldsForLot],
  );

  // ── Payload de attendees, na mesma ordem/agrupamento de ticketLots[] ────
  const buildAttendeesPayload = useCallback((): AttendeeInput[] => {
    const buyerCustomFields: CustomFieldAnswerInput[] = Object.entries(sharedCustomFieldValues)
      .filter(([, value]) => value.trim().length > 0)
      .map(([key, value]) => ({ key, value }));

    let unitIndex = 0;
    const attendees: AttendeeInput[] = [];

    for (const lot of ticketLotsPayload) {
      for (let i = 0; i < lot.quantity; i++) {
        if (unitIndex === 0) {
          // Ticket #1 é sempre o próprio comprador.
          attendees.push({
            name: buyerName.trim(),
            cpf: onlyDigits(buyerCpf),
            phone: onlyDigits(buyerPhone),
            customFields: buyerCustomFields.filter((field) =>
              filterCustomFieldsForLot(lot.ticketLotId).some((f) => f.key === field.key),
            ),
          });
        } else {
          const additional = additionalAttendees[unitIndex - 1];
          if (!additional || additional.sameAsBuyer) {
            attendees.push({
              name: buyerName.trim(),
              cpf: onlyDigits(buyerCpf),
              phone: onlyDigits(buyerPhone),
              customFields: buyerCustomFields.filter((field) =>
                filterCustomFieldsForLot(lot.ticketLotId).some((f) => f.key === field.key),
              ),
            });
          } else {
            attendees.push({
              name: additional.name.trim(),
              cpf: onlyDigits(additional.cpf),
              phone: onlyDigits(additional.phone),
              customFields: Object.entries(additional.customFieldValues)
                .filter(([, value]) => value.trim().length > 0)
                .map(([key, value]) => ({ key, value })),
            });
          }
        }
        unitIndex += 1;
      }
    }

    return attendees;
  }, [
    ticketLotsPayload,
    buyerName,
    buyerCpf,
    buyerPhone,
    additionalAttendees,
    sharedCustomFieldValues,
    filterCustomFieldsForLot,
  ]);

  // ── Tela atual ───────────────────────────────────────────────────────────
  const [step, setStep] = useState<CheckoutStep>("checkout");

  // ── Forma de pagamento ───────────────────────────────────────────────────
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(null);

  // Pré-seleciona Pix assim que a cotação chegar (padrão recomendado — aprovação
  // imediata); se só cartão estiver disponível, seleciona esse.
  useEffect(() => {
    if (paymentMethod !== null || !quote) return;
    const available = quote.availablePaymentMethods;
    if (available.includes("PIX")) setPaymentMethod("PIX");
    else if (available.length === 1) setPaymentMethod(available[0]);
  }, [paymentMethod, quote]);

  // ── Cartão ───────────────────────────────────────────────────────────────
  const [cardNumber, setCardNumber] = useState("");
  const [cardHolderName, setCardHolderName] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvv, setCardCvv] = useState("");
  const [installments, setInstallments] = useState(1);

  const [billingCep, setBillingCep] = useState("");
  const [billingStreet, setBillingStreet] = useState("");
  const [billingNumber, setBillingNumber] = useState("");
  const [billingNeighborhood, setBillingNeighborhood] = useState("");
  const [billingCity, setBillingCity] = useState("");
  const [billingState, setBillingState] = useState("");
  const [isLookingUpCep, setIsLookingUpCep] = useState(false);
  const [cepError, setCepError] = useState<string | null>(null);

  const lookupBillingCep = useCallback(async (rawCep: string) => {
    const cep = onlyDigits(rawCep);
    if (cep.length !== 8) return;

    setIsLookingUpCep(true);
    setCepError(null);
    try {
      const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const data = (await response.json()) as ViaCepAddress;
      if (data.erro) {
        setCepError("CEP não encontrado.");
        return;
      }
      setBillingStreet(data.logradouro ?? "");
      setBillingNeighborhood(data.bairro ?? "");
      setBillingCity(data.localidade ?? "");
      setBillingState(data.uf ?? "");
    } catch {
      setCepError("Não foi possível buscar o CEP.");
    } finally {
      setIsLookingUpCep(false);
    }
  }, []);

  // Busca automática assim que o CEP completa 8 dígitos — mesmo gatilho do b2c.
  useEffect(() => {
    const cep = onlyDigits(billingCep);
    if (cep.length === 8) {
      void lookupBillingCep(billingCep);
    } else {
      setCepError(null);
    }
  }, [billingCep, lookupBillingCep]);

  const isCardFormValid = useMemo(
    () =>
      onlyDigits(cardNumber).length >= 13 &&
      cardHolderName.trim().length >= 3 &&
      onlyDigits(cardExpiry).length === 4 &&
      cardCvv.length >= 3 &&
      onlyDigits(billingCep).length === 8 &&
      billingStreet.trim().length > 0 &&
      billingNumber.trim().length > 0 &&
      billingNeighborhood.trim().length > 0 &&
      billingCity.trim().length > 0 &&
      billingState.trim().length === 2,
    [cardNumber, cardHolderName, cardExpiry, cardCvv, billingCep, billingStreet, billingNumber, billingNeighborhood, billingCity, billingState],
  );

  // ── Compra + pagamento ───────────────────────────────────────────────────
  const idempotencyKeyRef = useRef(generateIdempotencyKey());
  const startNewAttempt = useCallback(() => {
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, []);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [pixSession, setPixSession] = useState<{
    orderId: string;
    qrCodeText: string;
    qrCodeImage: string | null;
    expiresAt: string;
  } | null>(null);
  const [isPollingPix, setIsPollingPix] = useState(false);
  const [orderData, setOrderData] = useState<CheckoutOrderData | null>(null);
  const [successTickets, setSuccessTickets] = useState<SuccessTicket[]>([]);
  const [successOrderId, setSuccessOrderId] = useState<string | null>(null);
  const [successTotalCents, setSuccessTotalCents] = useState(0);

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);
    pollIntervalRef.current = null;
    pollTimeoutRef.current = null;
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const pollOrderStatus = useCallback(
    (orderId: string): Promise<CheckoutOrderData> => {
      stopPolling();
      return new Promise<CheckoutOrderData>((resolve, reject) => {
        const tick = async () => {
          try {
            const order = await checkoutService.getOrder(orderId);
            setOrderData(order);
            if (order.status === "PAID") {
              stopPolling();
              resolve(order);
            } else if (ORDER_TERMINAL_FAILURE_STATUSES.includes(order.status)) {
              stopPolling();
              reject(new Error("O pagamento não foi concluído. Tente novamente."));
            }
          } catch {
            // Falha pontual de rede numa tentativa: ignora, a próxima tenta de novo.
          }
        };

        pollIntervalRef.current = setInterval(tick, POLL_INTERVAL_MS);
        pollTimeoutRef.current = setTimeout(() => {
          stopPolling();
          reject(new Error("Tempo esgotado aguardando a confirmação do pagamento."));
        }, POLL_TIMEOUT_MS);

        void tick();
      });
    },
    [stopPolling],
  );

  const buildBasePayload = useCallback(
    (): Omit<CreatePurchasePayload, "payment"> => ({
      fullName: buyerName.trim(),
      phone: onlyDigits(buyerPhone),
      cpf: onlyDigits(buyerCpf),
      email: buyerEmail,
      ticketLots: ticketLotsPayload,
      attendees: buildAttendeesPayload(),
      ...(couponCode ? { couponCode } : {}),
      // Trava o preço no valor do quote vigente (30min de TTL) — se ele já tiver
      // expirado quando a compra for confirmada, o backend recalcula ao vivo.
      ...(quote?.quoteId ? { quoteId: quote.quoteId } : {}),
    }),
    [buyerName, buyerPhone, buyerCpf, buyerEmail, ticketLotsPayload, buildAttendeesPayload, couponCode, quote?.quoteId],
  );

  const handlePurchaseError = useCallback(
    (err: unknown) => {
      let message = "Não foi possível concluir a compra. Tente novamente.";
      if (isApiError(err)) {
        message = err.message || message;
        if (err.code === "MARLIM_ERROR") {
          message = "Não foi possível processar o pagamento com este cartão. Verifique os dados e tente novamente.";
        }
        if (message.includes("Idempotency key already used")) {
          startNewAttempt();
        }
        if (err.code?.startsWith("COUPON_")) {
          removeCoupon();
        }
      }
      return message;
    },
    [startNewAttempt, removeCoupon],
  );

  const runPixPayment = useCallback(async () => {
    if (!event) return;
    setIsSubmitting(true);
    setPaymentError(null);
    try {
      const response = await checkoutService.createPurchase(event.id, {
        ...buildBasePayload(),
        payment: {
          method: "PIX",
          expiresInMinutes: PIX_EXPIRES_IN_MINUTES,
          idempotencyKey: idempotencyKeyRef.current,
        },
      });

      const pix = response.payment?.pix;
      if (!pix?.qrCodeText) {
        throw new Error("Resposta de pagamento PIX incompleta.");
      }

      setPixSession({
        orderId: response.order.id,
        qrCodeText: pix.qrCodeText,
        qrCodeImage: pix.qrCodeImage,
        expiresAt: pix.expiresAt,
      });
      setIsSubmitting(false);
      setIsPollingPix(true);

      const finalOrder = await pollOrderStatus(response.order.id);
      setSuccessOrderId(finalOrder.id);
      setSuccessTotalCents(finalOrder.totalAmount);
      setSuccessTickets(
        finalOrder.items
          .filter((item) => item.ticket)
          .map((item) => ({
            id: item.ticket!.id,
            qrCode: item.ticket!.qrCode,
            attendeeName: item.ticket!.attendee?.name ?? "",
            lotName: item.ticketLot?.name ?? "",
          })),
      );
      setIsPollingPix(false);
      setStep("success");
    } catch (err) {
      setIsPollingPix(false);
      setPaymentError(handlePurchaseError(err));
    } finally {
      setIsSubmitting(false);
    }
  }, [event, buildBasePayload, pollOrderStatus, handlePurchaseError]);

  const createPixPayment = useCallback(() => {
    startNewAttempt();
    void runPixPayment();
  }, [startNewAttempt, runPixPayment]);

  const retryPixPayment = useCallback(() => {
    void runPixPayment();
  }, [runPixPayment]);

  const createFreeOrder = useCallback(async () => {
    if (!event) return false;
    setIsSubmitting(true);
    setPaymentError(null);
    try {
      const response = await checkoutService.createPurchase(event.id, buildBasePayload());
      setSuccessOrderId(response.order.id);
      setSuccessTotalCents(response.order.totalAmountCents);
      setSuccessTickets(
        response.tickets.map((ticket) => ({
          id: ticket.id,
          qrCode: ticket.qrCode,
          attendeeName: ticket.attendee?.name ?? "",
          lotName: ticket.orderItem?.ticketLot?.name ?? "",
        })),
      );
      setStep("success");
      return true;
    } catch (err) {
      setPaymentError(handlePurchaseError(err));
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [event, buildBasePayload, handlePurchaseError]);

  const applyPurchaseSuccess = useCallback((response: Awaited<ReturnType<typeof checkoutService.createPurchase>>) => {
    setSuccessOrderId(response.order.id);
    setSuccessTotalCents(response.order.totalAmountCents);
    setSuccessTickets(
      response.tickets.map((ticket) => ({
        id: ticket.id,
        qrCode: ticket.qrCode,
        attendeeName: ticket.attendee?.name ?? "",
        lotName: ticket.orderItem?.ticketLot?.name ?? "",
      })),
    );
    setStep("success");
  }, []);

  const runCardPayment = useCallback(async () => {
    if (!event) return;
    setIsSubmitting(true);
    setPaymentError(null);
    try {
      const response = await checkoutService.createPurchase(event.id, {
        ...buildBasePayload(),
        payment: {
          method: "CARD",
          creditCard: {
            holderName: cardHolderName.trim(),
            number: onlyDigits(cardNumber),
            expiryMonth: onlyDigits(cardExpiry).slice(0, 2),
            expiryYear: `20${onlyDigits(cardExpiry).slice(2, 4)}`,
            ccv: cardCvv,
          },
          creditCardHolderInfo: {
            name: buyerName.trim(),
            email: buyerEmail,
            cpfCnpj: onlyDigits(buyerCpf),
            postalCode: onlyDigits(billingCep),
            addressNumber: billingNumber.trim(),
            city: billingCity.trim() || undefined,
            state: billingState.trim() || undefined,
            street: billingStreet.trim() || undefined,
            zone: billingNeighborhood.trim() || undefined,
            phone: onlyDigits(buyerPhone) || undefined,
          },
          installments,
          idempotencyKey: idempotencyKeyRef.current,
        },
      });

      if (response.payment?.status !== "PAID") {
        throw new Error("Não foi possível confirmar o pagamento com este cartão.");
      }

      applyPurchaseSuccess(response);
    } catch (err) {
      setPaymentError(handlePurchaseError(err));
    } finally {
      setIsSubmitting(false);
    }
  }, [
    event,
    buildBasePayload,
    applyPurchaseSuccess,
    handlePurchaseError,
    cardHolderName,
    cardNumber,
    cardExpiry,
    cardCvv,
    buyerName,
    buyerEmail,
    buyerCpf,
    buyerPhone,
    billingCep,
    billingNumber,
    billingCity,
    billingState,
    billingStreet,
    billingNeighborhood,
    installments,
  ]);

  const createCardPayment = useCallback(() => {
    startNewAttempt();
    void runCardPayment();
  }, [startNewAttempt, runCardPayment]);

  const retryCardPayment = useCallback(() => {
    void runCardPayment();
  }, [runCardPayment]);

  const runCardRedirectPayment = useCallback(async () => {
    if (!event) return;
    setIsSubmitting(true);
    setPaymentError(null);
    try {
      const response = await checkoutService.createPurchase(event.id, {
        ...buildBasePayload(),
        payment: {
          method: "CARD",
          installments: 1,
          idempotencyKey: idempotencyKeyRef.current,
        },
      });

      const redirectUrl = response.payment?.action?.redirectUrl ?? response.payment?.checkoutUrl;
      if (!redirectUrl) {
        throw new Error("Não foi possível iniciar o pagamento com cartão.");
      }
      await Linking.openURL(redirectUrl);
    } catch (err) {
      setPaymentError(handlePurchaseError(err));
    } finally {
      setIsSubmitting(false);
    }
  }, [event, buildBasePayload, handlePurchaseError]);

  const createCardRedirectPayment = useCallback(() => {
    startNewAttempt();
    void runCardRedirectPayment();
  }, [startNewAttempt, runCardRedirectPayment]);

  // ── Validação + envio único (tela unificada) ─────────────────────────────
  const isBuyerValid = useMemo(
    () => buyerName.trim().length >= 3 && isValidCpf(buyerCpf) && onlyDigits(buyerPhone).length >= 10,
    [buyerName, buyerCpf, buyerPhone],
  );

  const areAdditionalAttendeesValid = useMemo(() => {
    // Unidade 0 (comprador) fica de fora — mesma ordem/agrupamento de ticketLotsPayload
    // usada em buildAttendeesPayload.
    const flatLotIds: string[] = [];
    for (const lot of ticketLotsPayload) {
      for (let i = 0; i < lot.quantity; i++) flatLotIds.push(lot.ticketLotId);
    }
    const attendeeLotIds = flatLotIds.slice(1);
    return additionalAttendees.every((attendee, index) =>
      isAdditionalAttendeeValid(attendee, attendeeLotIds[index] ?? ""),
    );
  }, [additionalAttendees, ticketLotsPayload, isAdditionalAttendeeValid]);

  const canSubmitCheckout = useMemo(() => {
    if (!quote || quoteLoading) return false;
    if (!isBuyerValid || !areAdditionalAttendeesValid || !areRequiredCustomFieldsFilled) return false;
    if (requiresTermsAcceptance && !acceptedTerms) return false;
    if (quote.isFree) return true;
    if (!paymentMethod) return false;
    if (paymentMethod === "CARD" && (quote.card?.flow ?? "TRANSPARENT") === "TRANSPARENT" && !isCardFormValid) {
      return false;
    }
    return true;
  }, [
    quote,
    quoteLoading,
    isBuyerValid,
    areAdditionalAttendeesValid,
    areRequiredCustomFieldsFilled,
    requiresTermsAcceptance,
    acceptedTerms,
    paymentMethod,
    isCardFormValid,
  ]);

  const submitCheckout = useCallback(() => {
    if (!quote) return;
    if (quote.isFree) {
      void createFreeOrder();
      return;
    }
    if (paymentMethod === "PIX") {
      createPixPayment();
      setStep("pix");
      return;
    }
    if (paymentMethod === "CARD") {
      const flow = quote.card?.flow ?? "TRANSPARENT";
      if (flow === "REDIRECT") createCardRedirectPayment();
      else createCardPayment();
    }
  }, [quote, paymentMethod, createFreeOrder, createPixPayment, createCardRedirectPayment, createCardPayment]);

  // ── Analytics (funil da compra) ──────────────────────────────────────────
  const paymentKind: CheckoutPaymentKind | null = quote?.isFree ? "FREE" : paymentMethod;
  const analyticsRef = useRef({ eventId: event?.id ?? "", paymentKind, totalQuantity, hasCoupon: Boolean(couponCode) });
  analyticsRef.current = { eventId: event?.id ?? "", paymentKind, totalQuantity, hasCoupon: Boolean(couponCode) };

  useEffect(() => {
    if (event?.id && totalQuantity > 0) track("checkout_started", { event_id: event.id, ticket_quantity: totalQuantity });
  }, [event?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- uma vez por checkout aberto

  useEffect(() => {
    if (!pixSession) return;
    track("pix_generated", { event_id: analyticsRef.current.eventId, order_id: pixSession.orderId, total_cents: quote?.pix?.totalCents ?? quote?.finalAmountCents ?? 0 });
  }, [pixSession?.orderId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (step !== "success" || !successOrderId) return;
    const { eventId, paymentKind: kind, hasCoupon } = analyticsRef.current;
    track("purchase_completed", {
      event_id: eventId,
      order_id: successOrderId,
      payment_method: kind ?? "FREE",
      total_cents: successTotalCents,
      revenue: successTotalCents / 100,
      ticket_quantity: successTickets.length || analyticsRef.current.totalQuantity,
      has_coupon: hasCoupon,
    });
  }, [step, successOrderId]); // eslint-disable-line react-hooks/exhaustive-deps -- uma vez por pedido concluído

  useEffect(() => {
    if (!paymentError) return;
    const { eventId, paymentKind: kind } = analyticsRef.current;
    track("purchase_failed", { event_id: eventId, payment_method: kind, error_message: paymentError.slice(0, 200) });
  }, [paymentError]);

  // ── Total a pagar (com a taxa da plataforma) ─────────────────────────────
  /**
   * Total que o comprador paga de verdade no método escolhido. O quote devolve a taxa
   * embutida em pix.totalCents e no total de cada parcela do cartão; finalAmountCents é
   * só o valor dos ingressos após desconto, SEM a taxa — mostrá-lo como "Total"
   * escondia a taxa do comprador (principalmente com cupom aplicado).
   */
  const payableTotalCents = useMemo(() => {
    if (!quote || quote.isFree) return 0;
    if (paymentMethod === "CARD") {
      const option =
        quote.card?.installments.find((item) => item.installments === installments) ?? quote.card?.installments[0];
      if (option) return option.totalCents;
    }
    return quote.pix?.totalCents ?? quote.finalAmountCents;
  }, [quote, paymentMethod, installments]);

  /** Taxa de serviço do resumo: total do PIX (sem juros de parcelamento) menos o valor dos ingressos. */
  const serviceFeeCents =
    quote && !quote.isFree ? Math.max((quote.pix?.totalCents ?? quote.finalAmountCents) - quote.finalAmountCents, 0) : 0;

  return {
    event,
    ticketLotsPayload,
    totalQuantity,
    quote,
    payableTotalCents,
    serviceFeeCents,
    quoteLoading,
    quoteError,
    couponCode,
    couponInput,
    setCouponInput,
    couponError,
    isValidatingCoupon,
    applyCoupon,
    removeCoupon,
    requiresTermsAcceptance,
    acceptedTerms,
    setAcceptedTerms,
    buyerEmail,
    buyerName,
    setBuyerName,
    buyerCpf,
    setBuyerCpf,
    buyerPhone,
    setBuyerPhone,
    hasCustomFields,
    perAttendeeCustomFields,
    relevantCustomFields,
    filterCustomFieldsForLot,
    sharedCustomFieldValues,
    setSharedCustomFieldValues,
    areRequiredCustomFieldsFilled,
    additionalAttendees,
    updateAdditionalAttendee,
    isAdditionalAttendeeValid,
    step,
    setStep,
    isBuyerValid,
    canSubmitCheckout,
    submitCheckout,
    isSubmitting,
    paymentError,
    pixSession,
    isPollingPix,
    orderData,
    successTickets,
    successOrderId,
    successTotalCents,
    createPixPayment,
    retryPixPayment,
    createFreeOrder,
    paymentMethod,
    setPaymentMethod,
    cardNumber,
    setCardNumber,
    cardHolderName,
    setCardHolderName,
    cardExpiry,
    setCardExpiry,
    cardCvv,
    setCardCvv,
    installments,
    setInstallments,
    billingCep,
    setBillingCep,
    billingStreet,
    setBillingStreet,
    billingNumber,
    setBillingNumber,
    billingNeighborhood,
    setBillingNeighborhood,
    billingCity,
    setBillingCity,
    billingState,
    setBillingState,
    isLookingUpCep,
    cepError,
    lookupBillingCep,
    isCardFormValid,
    createCardPayment,
    retryCardPayment,
    createCardRedirectPayment,
  };
}

export type UseCheckoutReturn = ReturnType<typeof useCheckout>;
