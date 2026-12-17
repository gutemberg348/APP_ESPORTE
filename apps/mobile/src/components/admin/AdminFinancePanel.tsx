import React, { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Settings2 } from "lucide-react-native";
import type {
  FinancialSettings,
  SaleChannel, CommissionRule,
  TicketFinancial,
  FinancialSummary,
  ClubPayout,
} from "@nacional/shared/finance";
import { centsInput } from "@nacional/shared/forms";
import { financeApi } from "../../services/finance";
import { pagBankApi } from "../../services/pagbank";
import { withdrawalsApi } from "../../services/withdrawals";
import { useSession } from "../../providers/SessionProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { messageOf, money } from "../../utils/format";
import { weekdays as days } from "../../utils/admin";
import { parseAmount } from "../../utils/payments";
import { Text } from "../Typography";
import { Panel } from "../ui";
import { Sheet } from "../Sheet";
import {
  AdminButton,
  AdminField,
  AdminSelect,
  AdminToggle,
  AdminFormGrid,
  AdminSection,
  AdminNotice,
  AdminDateTimeField,
} from "./AdminControls";
import { PayoutAttachments } from "./PayoutAttachments";
import { AdminTable, AdminBadge, useDesktopAdmin } from "./AdminLayout";
import { ReportMetrics, useAdminReport } from "./AdminReportControls";
import { useShopAction } from "./shop/useShopAction";
const loadSummary = (token: string) => financeApi.summary(token);
const loadWithdrawals = (token: string) => withdrawalsApi.summary(token);
const alertFilters = { limit: "1", offset: "0" };
export function AdminPayoutAlert({
  refreshKey,
  onOpen,
}: {
  refreshKey: number;
  onOpen: () => void;
}) {
  const { member } = useSession();
  const owner = member?.role === "OWNER";
  const { data } = useAdminReport(loadWithdrawals, alertFilters, refreshKey);
  if (!data || !(owner ? data.pendingCount : !data.directClubReceipts && data.availableToRequestCents)) return null;
  return (
    <AdminNotice tone={owner ? "warning" : "neutral"}>
      <View style={{ gap: 9 }}>
        <Text>
          {owner
            ? `${data.pendingCount} ${data.pendingCount === 1 ? "pedido de saque em análise" : "pedidos de saque em análise"} · ${money(data.pendingCents)}`
            : data.canRequestToday === false
              ? `${money(data.availableToRequestCents)} de saldo para o próximo dia de saque.`
              : `${money(data.availableToRequestCents)} disponíveis para solicitar saque.`}
        </Text>
        <AdminButton label={owner ? "Ver pedidos de saque" : "Abrir repasses"} onPress={onOpen} />
      </View>
    </AdminNotice>
  );
}
const percent = (bps: number) =>
  (bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const channels: Record<SaleChannel, string> = {
  ONLINE: "Ingresso online · app e site", COUNTER_CASH: "Bilheteria · dinheiro",
  COUNTER_CARD: "Bilheteria · cartão físico", COUNTER_PIX: "Bilheteria · Pix",
  TERMINAL_CARD: "Moderninha · cartão", TERMINAL_PIX: "Moderninha · Pix",
};
const channelIds = Object.keys(channels) as SaleChannel[];
const counterMethod: Partial<Record<SaleChannel, string>> = {
  COUNTER_CASH: "CASH", COUNTER_CARD: "CARD", COUNTER_PIX: "PIX", TERMINAL_CARD: "PAGBANK", TERMINAL_PIX: "PIX",
};
const formatRule = (rule: CommissionRule) => rule.mode === "PERCENT" ? percent(rule.value) + "%" : money(rule.value) + (rule.mode === "PER_TICKET" ? " / ingresso" : " / venda");
const pixReceipts = new Set<SaleChannel>(["ONLINE", "COUNTER_PIX", "TERMINAL_PIX"]);
function bps(value: string) {
  if (!/^\d{1,3}([,.]\d{1,2})?$/.test(value))
    throw new Error("Informe um percentual entre 0 e 100, com até duas casas.");
  const result = Math.round(Number(value.replace(",", ".")) * 100);
  if (result > 10000)
    throw new Error("O percentual não pode ultrapassar 100%.");
  return result;
}
export function AdminFinancePanel({
  refreshKey,
  onOpenWithdrawals,
}: {
  refreshKey: number;
  onOpenWithdrawals: () => void;
}) {
  const { token, member } = useSession(),
    { colors } = useTheme(),
    [revision, setRevision] = useState(0),
    [tab, setTab] = useState("Resumo"),
    [adopt, setAdopt] = useState(false),
    [oldOrder, setOldOrder] = useState<(Pick<FinancialSummary["legacyCounterSales"][number], "id" | "metodoBalcao" | "valorTotalCentavos"> & { source: "manual" | "counter" }) | null>(null),
    [oldFee, setOldFee] = useState(""),
    [oldChannel, setOldChannel] = useState<SaleChannel | "">(""),
    [legacyReason, setLegacyReason] = useState("");
  const filters = useMemo(() => ({ limit: "25", offset: "0" }), []),
    summary = useAdminReport(loadSummary, filters, refreshKey + revision),
    { busy, error, run } = useShopAction();
  const reload = async () => {
    setRevision((value) => value + 1);
  };
  const totals = summary.data;
  const direct = totals?.directClubReceipts === true;
  const oldOrders = [
    ...(totals?.legacyCounterSales ?? []).map(order => ({ ...order, source: "counter" as const, reference: order.id })),
    ...(totals?.legacyManualSales ?? []).map(sale => ({ id: sale.id, reference: sale.reference, source: "manual" as const,
      metodoBalcao: null, valorTotalCentavos: sale.amountCents,
      partida: { timeMandante: sale.ticket.match.homeTeam, timeVisitante: sale.ticket.match.awayTeam } })),
  ];
  const owner = member?.role === "OWNER";
  return (
    <View style={{ gap: 22 }}>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {["Resumo", "Por pagamento", "Configurações"].map((name) => (
          <AdminButton
            key={name}
            label={name}
            primary={tab === name}
            onPress={() => setTab(name)}
          />
        ))}
      </View>
      {!!(summary.error || error) && (
        <AdminNotice tone="error">{summary.error || error}</AdminNotice>
      )}
      {tab === "Configurações" ? (
        <AdminFinanceSettings refreshKey={refreshKey} onSaved={reload} />
      ) : (
        <>
          <ReportMetrics
            items={[
              {
                label: direct ? "A repassar à empresa" : "Saldo do acerto com o clube",
                value: totals ? money(direct ? totals.companyDueCents : totals.outstandingCents) : "—",
                hint: direct ? "Saldo que o clube precisa transferir à empresa" : totals
                  ? `${money(totals.availableCents)} liberados para envio`
                  : "Recebimentos menos repasses já registrados",
              },
              {
                label: "Comissão da empresa",
                value: totals ? money(totals.companyCents) : "—",
                hint: "Soma das comissões por pagamento",
              },
              {
                label: "Comissão nas vendas recebidas pelo clube",
                value: totals ? money(totals.commissionOnClubReceiptsCents) : "—",
                hint: "Comissões geradas pelas vendas que o clube recebeu diretamente",
              },
              {
                label: "Taxas do gateway",
                value: totals ? money(totals.gatewayFeeCents) : "—",
                hint: totals?.pendingFeeCount
                  ? `${totals.pendingFeeCount} recebimento(s) com tarifa estimada`
                  : "Tarifas conciliadas ou informadas na conferência",
              },
              {
                label: direct ? "Já repassado à empresa" : "Já enviado ao time",
                value: totals ? money(direct ? totals.totalPaidToCompanyCents : totals.totalSentCents) : "—",
                hint: "Somente repasses manuais confirmados",
              },
            ]}
          />
          {!direct && totals && totals.outstandingCents < 0 && (
            <AdminNotice tone="warning">
              Saldo devedor do time de {money(-totals.outstandingCents)}.
              Os próximos créditos compensam esse valor antes de liberar novos saques.
            </AdminNotice>
          )}
          {!!totals?.blockedCount && (
            <AdminNotice tone="warning">
              {totals.blockedCount} recebimento(s) em revisão ou devolução.
              Valores bloqueados não são liberados para novos repasses.
            </AdminNotice>
          )}
          {!!totals?.legacyCount && (
            <Panel style={{ gap: 12 }}>
              <Text style={{ color: colors.muted, fontSize: 13 }}>
                {totals.legacyCount} recebimento(s) antigos, total{" "}
                {money(totals.legacyGrossCents)}, ainda sem regra financeira
                registrada. Não foram incluídos no saldo do time ou da empresa.
              </Text>
              {owner && <AdminButton
                label="Conferir e adotar regra atual nos antigos"
                disabled={busy}
                onPress={() => setAdopt(true)}
              />}
            </Panel>
          )}
          {tab === "Resumo" ? (
            <Panel style={{ gap: 12 }}>
              <AdminNotice>
                {direct ? "Confira as vendas recebidas pelo clube e os pagamentos da comissão em Repasses." : "Pedidos de saque, pagamentos realizados e comprovantes ficam em Repasses."}
              </AdminNotice>
              <AdminButton
                primary
                label="Abrir repasses"
                onPress={onOpenWithdrawals}
              />
            </Panel>
          ) : (
            <>
              {!!oldOrders.length && <AdminSection title="Recebimentos anteriores ao acerto" description="Confira cada pedido pago para incluí-lo no saldo com a regra atual.">
                {oldOrders.map(order => <Panel key={order.id} style={{ gap: 6 }}>
                  <Text>{order.partida.timeMandante} × {order.partida.timeVisitante} · {money(order.valorTotalCentavos)}</Text>
                  <Text selectable>{order.reference}</Text>
                  {owner && <AdminButton label="Conferir pedido" onPress={() => { setOldOrder(order); setOldChannel(""); setOldFee(""); setLegacyReason(""); }} />}
                </Panel>)}
              </AdminSection>}
              <FinancialReceipts refreshKey={refreshKey + revision} onSaved={reload} />
              <RefundCosts refreshKey={refreshKey + revision} />
            </>
          )}
        </>
      )}
      {owner && oldOrder && <Sheet visible title="Incluir venda no acerto" onClose={() => { if (!busy) setOldOrder(null); }}>
        <Text>{money(oldOrder.valorTotalCentavos)} · {oldOrder.id}</Text>
        <AdminSelect label="Canal confirmado" value={oldChannel} onChange={v => setOldChannel(v as SaleChannel)}
          options={channelIds.filter(id => oldOrder.source === "manual" || (id !== "ONLINE" &&
            (!oldOrder.metodoBalcao || counterMethod[id] === oldOrder.metodoBalcao))).map(id => ({ value: id, label: channels[id] }))} />
        {oldOrder.source === "manual" && <AdminField label="Tarifa conferida" prefix="R$" numeric value={oldFee} onChange={setOldFee} hint="Informe zero quando o recebimento foi sem tarifa." />}
        <AdminField label="Referência ou motivo da conferência" value={legacyReason} onChange={setLegacyReason} />
        {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
        <AdminButton primary label="Aplicar regra atual a esta venda" disabled={busy || !oldChannel || legacyReason.trim().length < 10 || (oldOrder.source === "manual" && !oldFee)}
          onPress={() => void run(async () => { if (!oldChannel) return; await financeApi.adoptSale(token!, oldOrder.source, oldOrder.id, oldChannel, legacyReason, oldOrder.source === "manual" ? parseAmount(oldFee, true) : undefined); setOldOrder(null); await reload(); })} />
      </Sheet>}
      {owner && adopt && (
        <Sheet
          visible
          title="Conferir recebimentos antigos"
          onClose={busy ? () => {} : () => setAdopt(false)}
        >
          <AdminNotice tone="warning">
            A regra atual será aplicada explicitamente a até 100 recebimentos
            antigos por operação. Confira o acordo com o clube antes de
            confirmar. O saldo usa a tarifa estimada até a conferência da tarifa efetiva.
          </AdminNotice>
          <AdminField
            label="Motivo e conferência realizada"
            value={legacyReason}
            onChange={setLegacyReason}
            multiline
          />
          {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
          <AdminButton
            primary
            label="Confirmar adoção da regra atual"
            loading={busy}
            disabled={legacyReason.trim().length < 10}
            onPress={() =>
              void run(async () => {
                await financeApi.adoptLegacy(token!, legacyReason);
                setAdopt(false);
                await reload();
              })
            }
          />
        </Sheet>
      )}
    </View>
  );
}
export function AdminFinanceSettings({ refreshKey, onSaved }: {
  refreshKey: number;
  onSaved?: () => void;
}) {
  const { token, member } = useSession();
  const { colors } = useTheme();
  const [data, setData] = useState<{ settings: FinancialSettings; direct: boolean } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!token) return;
    let active = true;
    setError("");
    void Promise.all([financeApi.settings(token), pagBankApi.status(token)]).then(([settings, pagBank]) => {
      if (active) setData(current => current && current.settings.version > settings.version ? current : { settings, direct: pagBank.enabled });
    }).catch(err => {
      if (active) setError(messageOf(err));
    });
    return () => { active = false; };
  }, [token, refreshKey, retry]);

  if (error) return <View style={{ gap: 10 }}>
    <AdminNotice tone="error">{error}</AdminNotice>
    <AdminButton label="Tentar novamente" onPress={() => setRetry(value => value + 1)} />
  </View>;
  if (!data) return <Text style={{ color: colors.muted }}>Consultando configurações…</Text>;
  const { settings, direct } = data;
  if (member?.role === "OWNER") return <View style={{ gap: 12 }}>
    {!!notice && <AdminNotice tone="success">{notice}</AdminNotice>}
    <FinanceSettingsForm key={settings.version} settings={settings} direct={direct} onSaved={saved => {
      setData({ settings: saved, direct });
      setNotice("Comissão e regras financeiras salvas.");
      onSaved?.();
    }} />
  </View>;
  return <ReportMetrics items={[
    ...channelIds.map(id => ({ label: channels[id], value: formatRule(settings.channelRules[id]), hint: direct && pixReceipts.has(id) ? "Pix do PagBank recebido pelo clube" : settings.channelRules[id].recipient === "CLUB" ? "Clube recebe a venda" : "Empresa recebe a venda" })),
    { label: "Tarifa prevista por cobrança", value: `${percent(settings.gatewayBps)}% + ${money(settings.gatewayFixedCents)}` },
    ...(!direct ? [{ label: "Dias para solicitar saque", value: settings.withdrawalWeekdays?.length === days.length ? "Todos os dias" : "Dias definidos pela empresa", hint: days.filter((_, day) => settings.withdrawalWeekdays?.includes(day)).join(", ") || undefined }] : []),
  ]} />;
}
function FinanceSettingsForm({
  settings,
  direct,
  onSaved,
}: {
  settings: FinancialSettings;
  direct: boolean;
  onSaved: (settings: FinancialSettings) => void;
}) {
  const { token } = useSession(),
    [company, setCompany] = useState(settings.companyName),
    [channel, setChannel] = useState<SaleChannel>("ONLINE"),
    [rules, setRules] = useState(() => channelIds.map(id => {
      const rule = settings.channelRules[id];
      return { ...rule, id, input: rule.mode === "PERCENT" ? percent(rule.value) : centsInput(rule.value) };
    })),
    [base, setBase] = useState(settings.commissionBase),
    [gatewayPct, setGatewayPct] = useState(percent(settings.gatewayBps)),
    [fixed, setFixed] = useState(centsInput(settings.gatewayFixedCents)),
    [withdrawalWeekdays, setWithdrawalWeekdays] = useState(() => settings.withdrawalWeekdays ?? days.map((_, day) => day)),
    [recipient, setRecipient] = useState(settings.clubRecipient),
    [pix, setPix] = useState(settings.clubPixKey),
    { busy, error, run } = useShopAction();
  const selected = rules.find(rule => rule.id === channel)!;
  function editRule(changes: Partial<Pick<typeof selected, "mode" | "recipient" | "input">>) {
    setRules(previous => previous.map(rule => rule.id === channel ? { ...rule, ...changes } : rule));
  }
  return (
    <Panel style={{ gap: 22 }}>
      <AdminSection
        title="Comissão por venda de ingressos"
        description="Escolha o canal, ajuste a comissão e salve. A regra vale a partir da próxima reserva."
      >
        <AdminField
          label="Nome da empresa"
          value={company}
          onChange={setCompany}
        />
        <AdminSelect label="Canal e meio de pagamento" value={channel} onChange={id => setChannel(id as SaleChannel)}
          options={channelIds.map(id => ({ value: id, label: channels[id] }))} />
        <AdminSelect label="Tipo de comissão" value={selected.mode}
          options={[{ value: "PERCENT", label: "Percentual por venda" }, { value: "FIXED", label: "Valor fixo por venda" }, { value: "PER_TICKET", label: "Valor fixo por ingresso" }]}
          onChange={mode => { if (mode !== selected.mode) editRule({ mode: mode as CommissionRule["mode"], input: "0" }); }} />
        <AdminField label="Comissão da empresa" prefix={selected.mode === "PERCENT" ? "%" : "R$"} numeric
          hint={selected.mode === "PER_TICKET" ? "Multiplicada pela quantidade de ingressos do pedido." : selected.mode === "FIXED" ? "Exemplo: R$ 0,50 por pedido, mesmo com vários ingressos." : "Exemplo: informe 10 para cobrar 10%."}
          value={selected.input} onChange={input => editRule({ input })} />
        {direct && pixReceipts.has(channel) && <AdminNotice>O Pix do PagBank neste canal é recebido na conta do clube.</AdminNotice>}
        {(!direct || !pixReceipts.has(channel) || channel === "ONLINE") && <AdminSelect
          label={direct && channel === "ONLINE" ? "Recebedor nos demais pagamentos" : "Quem recebe o pagamento?"} value={selected.recipient}
          options={[{ value: "COMPANY", label: "Empresa" }, { value: "CLUB", label: "Clube" }]}
          onChange={recipient => editRule({ recipient: recipient as CommissionRule["recipient"] })} />}
        <AdminSelect
          label="Base da comissão"
          value={base}
          onChange={(value) => setBase(value as typeof base)}
          options={[
            {
              value: "NET",
              label: "Líquido · descontar gateway antes de dividir",
              description: "A tarifa é descontada antes da divisão configurada.",
            },
            {
              value: "GROSS",
              label: "Bruto · comissão sobre o ingresso",
              description: "A taxa do gateway é descontada da parte do time.",
            },
          ]}
        />
      </AdminSection>
      <AdminSection
        title="Taxa prevista do gateway"
        description="Usada como previsão. Nos recebimentos Asaas, a tarifa real retornada pelo provedor prevalece; estimativas não são liberadas para repasse."
      >
        <AdminFormGrid>
          <AdminField
            label="Taxa percentual"
            prefix="%"
            value={gatewayPct}
            onChange={setGatewayPct}
            numeric
            grow
          />
          <AdminField
            label="Taxa fixa por cobrança"
            prefix="R$"
            value={fixed}
            onChange={setFixed}
            numeric
            grow
          />
        </AdminFormGrid>
        <AdminNotice>
          A taxa fixa incide uma vez por cobrança, mesmo que o pedido tenha
          vários ingressos. Recebimentos manuais permitem informar a taxa
          efetivamente paga.
        </AdminNotice>
      </AdminSection>
      {!direct && <>
      <AdminSection title="Repasse manual ao time">
        <AdminField
          label="Favorecido do time"
          value={recipient}
          onChange={setRecipient}
          maxLength={200}
        />
        <AdminField
          label="Chave Pix / dados para conferência (opcional)"
          value={pix}
          onChange={setPix}
          autoCapitalize="none"
          maxLength={200}
        />
        <AdminNotice>
          Esses dados ajudam a conferir o destino. O sistema não inicia
          transferências.
        </AdminNotice>
      </AdminSection>
      <AdminSection title="Dias para o time solicitar saque" description="Nos dias selecionados, o time pode pedir todo o saldo disponível, incluindo as vendas confirmadas no mesmo dia. O painel usa o horário de Patos (PB).">
        <AdminFormGrid>
          {days.map((label, day) => (
            <AdminToggle
              key={day}
              checkbox
              label={label}
              value={withdrawalWeekdays.includes(day)}
              disabled={busy}
              onChange={(checked) => setWithdrawalWeekdays((current) => checked ? [...current, day] : current.filter((selectedDay) => selectedDay !== day))}
            />
          ))}
        </AdminFormGrid>
        {withdrawalWeekdays.length === 0 && <AdminNotice tone="warning">Selecione pelo menos um dia de saque.</AdminNotice>}
      </AdminSection>
      </>}
      {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
      <AdminButton
        primary
        icon={Settings2}
        label="Salvar configurações financeiras"
        loading={busy}
        disabled={withdrawalWeekdays.length === 0}
        onPress={() =>
          void run(async () => {
            const channelRules = Object.fromEntries(rules.map(rule => {
              try {
                const value = rule.mode === "PERCENT" ? bps(rule.input) : parseAmount(rule.input, true);
                return [rule.id, { mode: rule.mode, recipient: rule.recipient, value }];
              } catch (error) {
                setChannel(rule.id);
                throw error;
              }
            })) as FinancialSettings["channelRules"];
            const saved = await financeApi.saveSettings(token!, {
              version: settings.version,
              companyName: company,
              companyBps: channelRules.ONLINE.mode === "PERCENT" ? channelRules.ONLINE.value : 0,
              channelRules,
              commissionBase: base,
              gatewayBps: bps(gatewayPct),
              gatewayFixedCents: parseAmount(fixed, true),
              payoutWeekday: settings.payoutWeekday,
              withdrawalWeekdays: [...withdrawalWeekdays].sort((a, b) => a - b),
              clubRecipient: recipient,
              clubPixKey: pix,
            });
            onSaved(saved);
          })
        }
      />
    </Panel>
  );
}
export function PayoutHistory({
  refreshKey,
  onSaved,
}: {
  refreshKey: number;
  onSaved: () => Promise<unknown>;
}) {
  const { token, member } = useSession(),
    { colors } = useTheme(),
    desktop = useDesktopAdmin(),
    [proof, setProof] = useState<ClubPayout | null>(null),
    [offset, setOffset] = useState(0),
    filters = useMemo(
      () => ({ limit: "25", offset: String(offset) }),
      [offset],
    ),
    { data, error, loading } = useAdminReport(
      financeApi.payouts,
      filters,
      refreshKey,
    ),
    [voided, setVoided] = useState<ClubPayout | null>(null),
    [reason, setReason] = useState(""),
    { busy, error: actionError, run } = useShopAction();
  const owner = member?.role === "OWNER";
  const payoutActions = (row: ClubPayout) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <AdminButton label="Comprovantes" onPress={() => setProof(row)} />
      {owner && !row.voidedAt && (
        <AdminButton
          label="Corrigir registro"
          variant="ghost"
          onPress={() => {
            setVoided(row);
            setReason("");
          }}
        />
      )}
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ color: colors.text, fontWeight: "600" }}>
        Histórico de repasses
      </Text>
      {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
      {desktop ? (
        <AdminTable
          minWidth={800}
          loading={loading}
          columns={[
            { label: "Transferência", width: 155 },
            { label: "Valor", width: 110 },
            { label: "Favorecido / comprovante", flex: 1.5 },
            { label: "Registro", flex: 1 },
            { label: "", width: 110 },
          ]}
          rows={(data?.items || []).map((row) => ({
            id: row.id,
            cells: [
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {new Date(row.transferredAt).toLocaleString("pt-BR", {
                  timeZone: "America/Fortaleza",
                })}
              </Text>,
              <Text style={{ color: colors.text }}>
                {money(row.amountCents)}
              </Text>,
              <View>
                <Text style={{ color: colors.muted, fontSize: 11 }}>
                  {row.direction === "TO_COMPANY" ? "Do clube para a empresa" : "Da empresa para o clube"}
                </Text>
                <Text style={{ color: colors.text, fontSize: 12 }}>
                  {row.recipient}
                </Text>
                <Text selectable style={{ color: colors.subtle, fontSize: 11 }}>
                  {row.reference}
                </Text>
              </View>,
              <View>
                <AdminBadge
                  label={row.voidedAt ? "Registro anulado" : "Confirmado"}
                  tone={row.voidedAt ? "danger" : "success"}
                />
                <Text style={{ color: colors.subtle, fontSize: 11 }}>
                  {row.actor?.name}
                </Text>
                {row.voidReason && (
                  <Text style={{ color: colors.subtle, fontSize: 11 }}>
                    {row.voidReason}
                  </Text>
                )}
              </View>,
              payoutActions(row),
            ],
          }))}
          empty="Nenhum repasse registrado."
        />
      ) : (
        <View style={{ gap: 12 }}>
          {(data?.items || []).map((row) => (
            <Panel key={row.id} style={{ gap: 10 }}>
              <AdminBadge
                label={row.voidedAt ? "Registro anulado" : row.direction === "TO_COMPANY" ? "Recebido pela empresa" : "Enviado ao clube"}
                tone={row.voidedAt ? "danger" : "success"}
              />
              <Text style={{ color: colors.text, fontWeight: "600" }}>
                {row.recipient} · {money(row.amountCents)}
              </Text>
              <Text selectable style={{ color: colors.muted, fontSize: 12 }}>
                {row.reference}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {new Date(row.transferredAt).toLocaleString("pt-BR")} ·{" "}
                {row.actor?.name}
              </Text>
              {row.voidReason && <AdminNotice>{row.voidReason}</AdminNotice>}
              {payoutActions(row)}
            </Panel>
          ))}
          {!loading && !data?.items.length && (
            <AdminNotice>Nenhum repasse registrado.</AdminNotice>
          )}
        </View>
      )}
      {proof && (
        <Sheet
          visible
          title="Comprovantes do repasse"
          onClose={() => setProof(null)}
        >
          <Text style={{ color: colors.text }}>
            {proof.recipient} · {money(proof.amountCents)}
          </Text>
          <Text selectable style={{ color: colors.muted }}>
            {proof.reference}
          </Text>
          <PayoutAttachments
            parent={
              proof.withdrawal
                ? { withdrawalId: proof.withdrawal.id }
                : { payoutId: proof.id }
            }
            readOnly={!owner || Boolean(proof.voidedAt)}
          />
        </Sheet>
      )}
      <FinancePager
        offset={offset}
        total={data?.total || 0}
        loading={loading}
        onChange={setOffset}
      />
      {owner && voided && (
        <Sheet
          visible
          title="Anular registro incorreto"
          onClose={busy ? () => {} : () => setVoided(null)}
        >
          <AdminNotice tone="warning">
            Esta ação anula o lançamento de {money(voided.amountCents)} no painel e recalcula o saldo. Use se o repasse foi registrado por engano.
          </AdminNotice>
          <AdminField
            label="Explique o erro do lançamento"
            value={reason}
            onChange={setReason}
            multiline
          />
          {!!actionError && (
            <AdminNotice tone="error">{actionError}</AdminNotice>
          )}
          <AdminButton
            variant="danger"
            label="Confirmar correção do registro"
            loading={busy}
            disabled={reason.trim().length < 10}
            onPress={() =>
              void run(async () => {
                await financeApi.voidPayout(token!, voided.id, reason);
                setVoided(null);
                await onSaved();
              })
            }
          />
        </Sheet>
      )}
    </View>
  );
}
function FinancialReceipts({ refreshKey, onSaved }: { refreshKey: number; onSaved: () => Promise<void> }) {
  const { member, token } = useSession();
  const [receipt, setReceipt] = useState<TicketFinancial | null>(null);
  const [fee, setFee] = useState("");
  const action = useShopAction();
  const { colors } = useTheme(),
    [offset, setOffset] = useState(0),
    filters = useMemo(
      () => ({ limit: "25", offset: String(offset) }),
      [offset],
    ),
    { data, error, loading } = useAdminReport(
      financeApi.receipts,
      filters,
      refreshKey,
    );
  return (
    <View style={{ gap: 14 }}>
      <AdminNotice>
        Em cada linha: bruto − devolvido = gateway + empresa + time. Se uma
        devolução ocorrer após o repasse, a diferença permanece para compensar
        na próxima semana.
      </AdminNotice>
      {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
      <AdminTable
        minWidth={1080}
        loading={loading}
        columns={[
          { label: "Comprador / partida", flex: 2 },
          { label: "Bruto", width: 95 },
          { label: "Devolvido", width: 95 },
          { label: "Gateway", width: 95 },
          { label: "Empresa", width: 95 },
          { label: "Time", width: 95 },
          { label: "Conferência", width: 170 },
        ]}
        rows={(data?.items || []).map((row) => ({
          id: row.id,
          cells: [
            <View>
              <Text style={{ color: colors.text, fontSize: 12 }}>
                {row.payment?.ticket.user.name ?? channels[row.policy.channel ?? "ONLINE"]}
              </Text>
              <Text style={{ color: colors.subtle, fontSize: 11 }}>
                {row.payment?.ticket.match.homeTeam ?? row.counterOrder?.partida.timeMandante} ×{" "}
                {row.payment?.ticket.match.awayTeam ?? row.counterOrder?.partida.timeVisitante}
              </Text>
              <Text selectable style={{ color: colors.subtle, fontSize: 10 }}>
                {row.payment?.ticket.id ?? row.counterOrder?.id}
              </Text>
            </View>,
            ...[
              row.grossCents,
              row.refundedCents,
              row.gatewayFeeCents,
              row.companyCents,
              row.clubCents,
            ].map((value, index) => (
              <Text
                key={index}
                style={{
                  color: value < 0 ? colors.danger : colors.text,
                  fontSize: 12,
                }}
              >
                {money(value)}
              </Text>
            )),
            <View style={{ gap: 4 }}>
              <AdminBadge
                label={
                  row.balanceExclusionId
                    ? "Fora do saldo · teste"
                    : row.blocked
                    ? "Em revisão"
                    : row.feeSource === "ESTIMATED"
                      ? "Taxa estimada"
                      : "Conciliado"
                }
                tone={
                  row.balanceExclusionId
                    ? "neutral"
                    : row.blocked
                    ? "danger"
                    : row.feeSource === "ESTIMATED"
                      ? "warning"
                      : "success"
                }
              />
              <Text style={{ color: colors.subtle, fontSize: 10 }}>
                {row.policy.companyUnitCents !== undefined ? money(row.policy.companyUnitCents) + " × " + row.policy.saleQuantity : row.policy.companyFixedCents !== undefined ? money(row.policy.companyFixedCents) : percent(row.policy.companyBps) + "%"} ·{" "}
                {row.policy.commissionBase === "NET" ? "líquido" : "bruto"}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 11 }}>
                {row.policy.recipient === "CLUB" ? "Recebido pelo clube · débito " + money(row.companyCents) : "Recebido pela empresa · crédito " + money(row.clubCents)}
              </Text>
              {member?.role === "OWNER" && row.feeSource === "ESTIMATED" && (
                <AdminButton label="Conferir tarifa" onPress={() => { setFee(centsInput(row.gatewayFeeCents)); setReceipt(row); }} />
              )}
            </View>,
          ],
        }))}
        empty="Ainda não há recebimentos com regra financeira registrada."
      />
      {receipt && <Sheet visible title="Conferir tarifa no extrato" onClose={() => { if (!action.busy) setReceipt(null); }}>
        <Text>Valor bruto {money(receipt.grossCents)}</Text>
        <AdminField label="Tarifa efetivamente cobrada" prefix="R$" numeric value={fee} onChange={setFee} />
        {!!action.error && <AdminNotice tone="error">{action.error}</AdminNotice>}
        <AdminButton label="Confirmar tarifa do extrato" primary disabled={action.busy || !fee} onPress={() => void action.run(async () => {
          await financeApi.confirmFee(token!, receipt.id, receipt.version, parseAmount(fee, true));
          setReceipt(null);
          await onSaved();
        })} />
      </Sheet>}
      <FinancePager
        offset={offset}
        total={data?.total || 0}
        loading={loading}
        onChange={setOffset}
      />
    </View>
  );
}
function RefundCosts({ refreshKey }: { refreshKey: number }) {
  const { colors } = useTheme(),
    [offset, setOffset] = useState(0),
    filters = useMemo(
      () => ({ limit: "25", offset: String(offset) }),
      [offset],
    ),
    { data, error, loading } = useAdminReport(
      financeApi.refundCosts,
      filters,
      refreshKey,
    );
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ color: colors.text, fontWeight: "600" }}>
        Devoluções sem emissão de ingresso
      </Text>
      <AdminNotice>
        Uma cobrança paga depois do prazo pode ser devolvida sem emitir
        ingresso. A tarifa que o gateway reteve continua sendo custo e é
        descontada do saldo do time. Esses valores também entram nos totais
        acima.
      </AdminNotice>
      {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
      <AdminTable
        minWidth={650}
        loading={loading}
        columns={[
          { label: "Pedido / cobrança", flex: 2 },
          { label: "Recebido", width: 110 },
          { label: "Devolvido", width: 110 },
          { label: "Custo retido", width: 110 },
        ]}
        rows={(data?.items || []).map((row) => ({
          id: row.id,
          cells: [
            <View>
              <Text selectable style={{ color: colors.text, fontSize: 11 }}>
                {row.intent.ticketId}
              </Text>
              <Text selectable style={{ color: colors.subtle, fontSize: 10 }}>
                {row.intent.providerReference}
              </Text>
            </View>,
            <Text style={{ color: colors.text }}>{money(row.grossCents)}</Text>,
            <Text style={{ color: colors.text }}>
              {money(row.refundedCents)}
            </Text>,
            <Text style={{ color: colors.danger }}>
              {money(row.gatewayFeeCents)}
            </Text>,
          ],
        }))}
        empty="Nenhuma cobrança devolvida sem emissão."
      />
      <FinancePager
        offset={offset}
        total={data?.total || 0}
        loading={loading}
        onChange={setOffset}
      />
    </View>
  );
}
function FinancePager({
  offset,
  total,
  loading,
  onChange,
}: {
  offset: number;
  total: number;
  loading: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <View
      style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}
    >
      <AdminButton
        label="Anterior"
        disabled={loading || !offset}
        onPress={() => onChange(Math.max(0, offset - 25))}
      />
      <AdminButton
        label="Próxima"
        disabled={loading || offset + 25 >= total}
        onPress={() => onChange(offset + 25)}
      />
    </View>
  );
}
