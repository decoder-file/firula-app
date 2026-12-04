import { apiClient } from "@/api/client";
import type { ApiResponse } from "@/api/types";
import type { UserTicket } from "@/data/mockData";

/**
 * "PROCESSING" é derivado pelo back-end: o PIX foi gerado e o pagamento ainda não foi confirmado.
 * O ingresso aparece na lista, sem QR Code, até a confirmação chegar.
 */
export type CustomerTicketStatus = "VALID" | "USED" | "CANCELLED" | "EXPIRED" | "PROCESSING" | string;

export interface CustomerTicketProcessing {
  title: string;
  message: string;
  /** Prazo do PIX; null quando o gateway não informou. */
  expiresAt: string | null;
}

export interface CustomerTicketEventOrganization {
  id: string;
  tradeName: string;
}

export interface CustomerTicketEventLocation {
  address: string;
  city: string;
  state: string;
}

export interface CustomerTicketEvent {
  id: string;
  /** Slug público usado pela rota de detalhes do evento. */
  slug?: string | null;
  name: string;
  startsAt: string;
  /** Fim do evento — presente em eventos de múltiplos dias. */
  endsAt?: string | null;
  coverUrl?: string;
  organization: CustomerTicketEventOrganization;
  location: CustomerTicketEventLocation;
}

export interface CustomerTicketAttendee {
  id: string;
  name: string;
  email: string;
}

export interface CustomerTicketLot {
  id: string;
  name: string;
  price: number;
  type?: string;
  /** Datas/horários válidos, presente quando `type === "PASSPORT"`. */
  passportValidDates?: string[];
}

export interface CustomerTicket {
  canTransfer: boolean;
  transferBlockedReason: string | null;
  id: string;
  status: CustomerTicketStatus;
  /** Presente só quando status === "PROCESSING". */
  processing?: CustomerTicketProcessing | null;
  event: CustomerTicketEvent;
  attendee: CustomerTicketAttendee;
  ticketLot: CustomerTicketLot;
  usedAt: string | null;
  createdAt: string;
}

interface CustomerTicketsResponse {
  success: boolean;
  data: CustomerTicket[];
}

export interface PurchaseTicketPayload {
  eventId: string;
  ticketTypeId: string;
  quantity: number;
  couponCode?: string;
}

export const ticketsService = {
  getMyTickets: async (): Promise<CustomerTicket[]> => {
    const { data } =
      await apiClient.get<CustomerTicketsResponse>("/public/customer/tickets");
    return data.data;
  },

  getAppleWalletPassUrl: async (ticketId: string): Promise<string> => {
    const { data } = await apiClient.post<{ success: boolean; data: { passUrl: string } }>(
      `/public/customer/tickets/${ticketId}/pass`,
    );
    return data.data.passUrl;
  },

  getGoogleWalletUrl: async (ticketId: string): Promise<string> => {
    const { data } = await apiClient.get<{ success: boolean; data: { url: string } }>(
      `/public/customer/tickets/${ticketId}/google-wallet`,
    );
    return data.data.url;
  },

  getById: async (id: string): Promise<UserTicket> => {
    const { data } = await apiClient.get<ApiResponse<UserTicket>>(
      `/tickets/${id}`,
    );
    return data.data;
  },

  purchase: async (payload: PurchaseTicketPayload): Promise<UserTicket> => {
    const { data } = await apiClient.post<ApiResponse<UserTicket>>(
      "/tickets/purchase",
      payload,
    );
    return data.data;
  },
};
