import type { ReactElement } from "react";
import { fireEvent, render } from "@testing-library/react-native";

import { ThemeProvider } from "@/design-system";

import { TicketBilhete } from "@/features/tickets/components/TicketBilhete";
import type { AppTicket } from "@/features/tickets/types";

const renderWithTheme = (ui: ReactElement) => render(<ThemeProvider initialMode="light">{ui}</ThemeProvider>);

const base: AppTicket = {
  id: "t1",
  event: "Copa Firula",
  tier: "Pista",
  dateLabel: "10 de dez. de 2026",
  city: "Belo Horizonte/MG",
  code: "FIRULA-T1",
  status: "active",
  holderName: "Maria Souza",
};

describe("TicketBilhete — ingresso em processamento", () => {
  it("mostra o status e a mensagem clara, sem botão de QR Code nem de carteira", () => {
    const { getByText, queryByText, getByTestId } = renderWithTheme(
      <TicketBilhete
        ticket={{ ...base, status: "processing", processingMessage: "Se você já pagou o PIX, fique tranquilo: pode levar alguns minutos." }}
        onOpenQr={jest.fn()}
        onAddToWallet={jest.fn()}
      />,
    );

    expect(getByText("Processando")).toBeTruthy();
    expect(getByText("Pagamento em processamento")).toBeTruthy();
    expect(getByText(/Se você já pagou o PIX/)).toBeTruthy();
    expect(getByTestId("ticket-processing-notice")).toBeTruthy();
    expect(queryByText("QR")).toBeNull();
    expect(queryByText(/Wallet/)).toBeNull();
  });

  it("ingresso válido segue com QR e sem aviso de processamento", () => {
    const onOpenQr = jest.fn();
    const { getByText, queryByTestId } = renderWithTheme(<TicketBilhete ticket={base} onOpenQr={onOpenQr} />);

    expect(queryByTestId("ticket-processing-notice")).toBeNull();
    fireEvent.press(getByText("QR"));
    expect(onOpenQr).toHaveBeenCalledTimes(1);
  });
});
