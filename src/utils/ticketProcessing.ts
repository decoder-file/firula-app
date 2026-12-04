import type { CustomerTicket } from "@/services/tickets.service";

/** Texto padrão, usado se o back-end (versão antiga) não mandar a mensagem. */
export const PROCESSING_FALLBACK_MESSAGE =
  "Seu pedido foi recebido. Se você já pagou o PIX, fique tranquilo: a confirmação do banco pode levar alguns minutos e o seu ingresso será liberado aqui automaticamente, com o QR Code. Você também receberá um e-mail quando ele estiver pronto.";

/** Ingresso reservado, com o pagamento ainda sendo confirmado: não tem QR Code nem carteira. */
export const isTicketProcessing = (ticket: Pick<CustomerTicket, "status">): boolean => ticket.status === "PROCESSING";

export const getProcessingMessage = (ticket: Pick<CustomerTicket, "processing">): string =>
  ticket.processing?.message || PROCESSING_FALLBACK_MESSAGE;

/** A lista se atualiza sozinha enquanto houver ingresso aguardando confirmação. */
export const PROCESSING_REFETCH_MS = 15_000;
