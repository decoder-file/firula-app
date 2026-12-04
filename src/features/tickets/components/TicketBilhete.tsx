import React from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { CalendarDays, Clock3, MapPin, QrCode, ScanFace, User, Wallet } from "lucide-react-native";

import { Button, Text, useTheme } from "@/design-system";
import { STATUS_LABEL } from "@/features/tickets/constants";
import type { AppTicket } from "@/features/tickets/types";
import { formatPassportDates } from "@/utils/format";

export function TicketBilhete({
  ticket,
  onOpenQr,
  onAddToWallet,
  isAddingToWallet = false,
}: {
  ticket: AppTicket;
  onOpenQr: () => void;
  onAddToWallet?: () => void;
  isAddingToWallet?: boolean;
}) {
  const { colors } = useTheme();
  const active = ticket.status === "active";
  const expired = ticket.status === "expired";
  const processing = ticket.status === "processing";
  // O talão do ingresso é escuro de propósito nos DOIS temas: todos os textos dentro dele são
  // brancos fixos. Usar colors.text aqui quebrava no tema escuro (text = quase branco → fundo
  // branco com texto branco, como no Android em dark mode).
  const headerBg = active || processing ? "#141821" : "#5C6470";
  const accent = active ? colors.primary : expired || processing ? colors.warning : colors.border;
  const badgeBg = active ? "rgba(62,217,127,0.16)" : expired || processing ? "rgba(251,191,96,0.2)" : "rgba(255,255,255,0.18)";
  const badgeText = active ? "#3ED97F" : expired || processing ? "#FBBF60" : "#fff";
  const passportDates = formatPassportDates(ticket.passportValidDates);

  return (
    <View
      style={{
        borderRadius: 22,
        overflow: "hidden",
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
      }}
      accessibilityLabel={`Ingresso ${ticket.tier} para ${ticket.event}${ticket.holderName ? `, de ${ticket.holderName}` : ""}, ${ticket.dateLabel}, ${STATUS_LABEL[ticket.status]}`}
    >
      <View style={{ height: 3, backgroundColor: accent }} />
      <View
        style={{
          backgroundColor: headerBg,
          paddingHorizontal: 18,
          paddingVertical: 16,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 10,
          }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              token="caption"
              style={{ color: active ? "#3ED97F" : "#E7EAEE" }}
            >
              {ticket.tier.toUpperCase()}
            </Text>
            <Text
              token="subtitle"
              style={{ color: "#fff", fontWeight: "800", marginTop: 3 }}
            >
              {ticket.event}
            </Text>
          </View>
          <View
            style={{
              backgroundColor: badgeBg,
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 4,
            }}
          >
            <Text
              token="caption"
              style={{
                color: badgeText,
                textTransform: "none",
                letterSpacing: 0,
                fontSize: 10.5,
              }}
            >
              {STATUS_LABEL[ticket.status]}
            </Text>
          </View>
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            marginTop: 10,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <CalendarDays
              size={13}
              color="rgba(255,255,255,0.7)"
              strokeWidth={1.75}
            />
            <Text token="bodySm" style={{ color: "rgba(255,255,255,0.85)" }}>
              {ticket.dateLabel}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <MapPin
              size={13}
              color="rgba(255,255,255,0.7)"
              strokeWidth={1.75}
            />
            <Text token="bodySm" style={{ color: "rgba(255,255,255,0.85)" }}>
              {ticket.city}
            </Text>
          </View>
        </View>
      </View>

      <View style={{ height: 0, position: "relative" }}>
        <View
          style={[
            styles.notch,
            { left: -9, backgroundColor: colors.background },
          ]}
        />
        <View
          style={[
            styles.notch,
            { right: -9, backgroundColor: colors.background },
          ]}
        />
      </View>

      <View
        style={{
          borderTopWidth: 2,
          borderStyle: "dashed",
          borderTopColor: colors.border,
          padding: 14,
        }}
      >
        {processing ? (
          <View
            accessibilityRole="alert"
            testID="ticket-processing-notice"
            style={{
              flexDirection: "row",
              gap: 10,
              backgroundColor: "rgba(251,191,96,0.16)",
              borderRadius: 12,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Clock3 size={18} color={colors.warning} strokeWidth={2} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text token="caption" style={{ textTransform: "none", letterSpacing: 0, fontWeight: "800", fontSize: 13 }}>
                Pagamento em processamento
              </Text>
              <Text token="bodySm" color="muted" style={{ marginTop: 3, lineHeight: 19 }}>
                {ticket.processingMessage}
              </Text>
            </View>
          </View>
        ) : null}

        {ticket.holderName ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <User size={15} color={colors.textMuted} strokeWidth={2} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text token="caption" color="muted" style={{ textTransform: "none", letterSpacing: 0, fontSize: 11 }}>
                Participante
              </Text>
              <Text token="body" style={{ fontWeight: "700" }} numberOfLines={1}>
                {ticket.holderName}
              </Text>
            </View>
          </View>
        ) : null}

        {passportDates.length > 0 ? (
          <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 12, padding: 10, marginBottom: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 }}>
              <CalendarDays size={14} color={colors.text} strokeWidth={2} />
              <Text token="caption" style={{ textTransform: "none", letterSpacing: 0, fontWeight: "800", fontSize: 12 }}>
                Dias e horários válidos
              </Text>
            </View>
            {passportDates.map((formatted) => (
              <Text
                key={formatted}
                token="caption"
                color="muted"
                style={{ textTransform: "none", letterSpacing: 0, fontSize: 12, lineHeight: 18 }}
              >
                {formatted}
              </Text>
            ))}
          </View>
        ) : null}

        {/* Código numa linha inteira: dividindo a linha com os botões, a coluna encolhia e o
            código quebrava na vertical no Android (botão "Google Wallet" é largo). */}
        <Text
          numberOfLines={1}
          style={{
            fontFamily: "PlusJakartaSans-Medium",
            fontSize: 12,
            letterSpacing: 1.5,
            color: colors.textMuted,
          }}
        >
          {ticket.code}
        </Text>
        {ticket.facial ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              marginTop: 5,
            }}
          >
            <ScanFace size={13} color={colors.primaryText} strokeWidth={2} />
            <Text
              token="caption"
              color="primary"
              style={{
                textTransform: "none",
                letterSpacing: 0,
                fontSize: 11,
              }}
            >
              Facial ID ativo
            </Text>
          </View>
        ) : null}
        {/* Sem QR Code nem carteira enquanto o pagamento não é confirmado: ainda não vale para entrar. */}
        {processing ? null : (
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
          {active && onAddToWallet ? (
            <Button
              label={isAddingToWallet ? "…" : Platform.OS === "ios" ? "Apple Wallet" : "Google Wallet"}
              icon={Wallet}
              size="sm"
              variant="secondary"
              onPress={onAddToWallet}
              disabled={isAddingToWallet}
            />
          ) : null}
          <Button
            label="QR"
            icon={QrCode}
            size="sm"
            variant={active ? "primary" : "secondary"}
            onPress={onOpenQr}
          />
        </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  notch: {
    position: "absolute",
    top: -9,
    width: 18,
    height: 18,
    borderRadius: 999,
  },
});
