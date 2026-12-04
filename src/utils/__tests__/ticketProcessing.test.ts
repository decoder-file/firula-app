import { PROCESSING_FALLBACK_MESSAGE, PROCESSING_REFETCH_MS, getProcessingMessage, isTicketProcessing } from "../ticketProcessing";

describe("ticketProcessing", () => {
  it("só o status PROCESSING conta como em processamento", () => {
    expect(isTicketProcessing({ status: "PROCESSING" })).toBe(true);
    expect(isTicketProcessing({ status: "VALID" })).toBe(false);
    expect(isTicketProcessing({ status: "USED" })).toBe(false);
  });

  it("usa a mensagem do back-end e cai na padrão quando ela não vem (back-end antigo)", () => {
    expect(getProcessingMessage({ processing: { title: "t", message: "Mensagem do servidor", expiresAt: null } })).toBe("Mensagem do servidor");
    expect(getProcessingMessage({ processing: null })).toBe(PROCESSING_FALLBACK_MESSAGE);
    expect(getProcessingMessage({})).toBe(PROCESSING_FALLBACK_MESSAGE);
  });

  it("a mensagem padrão tranquiliza quem já pagou", () => {
    expect(PROCESSING_FALLBACK_MESSAGE).toMatch(/já pagou/);
    expect(PROCESSING_FALLBACK_MESSAGE).toMatch(/alguns minutos/);
  });

  it("confere de novo em 15 s", () => {
    expect(PROCESSING_REFETCH_MS).toBe(15_000);
  });
});
