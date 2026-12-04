import type { ImageSourcePropType } from "react-native";

export type TicketStatus = "active" | "used" | "expired" | "processing";

export interface AppTicket {
  id: string;
  event: string;
  tier: string;
  dateLabel: string;
  city: string;
  code: string;
  status: TicketStatus;
  /** Aviso mostrado enquanto o pagamento é confirmado (status "processing"). */
  processingMessage?: string;
  /** Nome de quem é dono do ingresso (o participante). */
  holderName?: string;
  facial?: boolean;
  image?: ImageSourcePropType;
  /** Datas/horários válidos, presente quando este ingresso é um passaporte. */
  passportValidDates?: string[];
}

export interface TicketsScreenProps {
  tickets: AppTicket[];
  isLoading?: boolean;
  renderQr?: (value: string, size: number) => React.ReactNode;
  onExplore?: () => void;
  onBack?: () => void;
  onAddToWallet?: (ticketId: string) => void;
  isAddingToWallet?: boolean;
}
