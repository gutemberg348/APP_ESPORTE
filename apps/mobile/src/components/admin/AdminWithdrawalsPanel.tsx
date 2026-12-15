import React, { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Plus, Search, Trash2 } from "lucide-react-native";
import type {
  FinancialSettings,
  TestBalancePreview,
  WithdrawalRequest,
  WithdrawalSummary,
} from "@nacional/shared/finance";
import {
  AdminButton,
  AdminField,
  AdminMenu,
  AdminNotice,
  AdminSelect,
  AdminToggle,
} from "./AdminControls";
import { AdminBadge, AdminTable, useDesktopAdmin } from "./AdminLayout";
import { ReportMetrics, useAdminReport } from "./AdminReportControls";
import { PayoutHistory } from "./AdminFinancePanel";
import { PayoutAttachments } from "./PayoutAttachments";
import { CompanyTransferForm, WithdrawalCreateForm, WithdrawalSendForm } from "./WithdrawalForms";
import { useShopAction } from "./shop/useShopAction";
import { Text } from "../Typography";
import { Sheet } from "../Sheet";
import { Panel } from "../ui";
import { withdrawalsApi } from "../../services/withdrawals";
import { financeApi } from "../../services/finance";
import { useSession } from "../../providers/SessionProvider";
import { useTheme } from "../../theme/ThemeProvider";
import { money } from "../../utils/format";
import { weekdays } from "../../utils/admin";
const loadSummary = (token: string) => withdrawalsApi.summary(token);
const summaryFilters = {};
const requestDateFormat = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const labels = {
  PENDING: "Em análise",
  SENT: "Pago",
  CANCELED: "Rejeitado",
  VOIDED: "Pagamento anulado",
} as const;
const tabs = ["Pedidos", "Pagamentos realizados"] as const;
export function AdminWithdrawalsPanel({ refreshKey }: { refreshKey: number }) {
  const { token, member } = useSession(),
    { colors } = useTheme(),
    desktop = useDesktopAdmin(),
    { busy, error, run } = useShopAction();
  const owner = member?.role === "OWNER";
  const [selectedTab, setTab] = useState<(typeof tabs)[number] | null>(null),
    [revision, setRevision] = useState(0),
    [status, setStatus] = useState(owner ? "PENDING" : ""),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [offset, setOffset] = useState(0),
    [settings, setSettings] = useState<FinancialSettings | null>(null),
    [create, setCreate] = useState(false),
    [send, setSend] = useState<WithdrawalRequest | null>(null),
    [files, setFiles] = useState<WithdrawalRequest | null>(null),
    [cancel, setCancel] = useState<WithdrawalRequest | null>(null),
    [reason, setReason] = useState(""),
    [cleanup, setCleanup] = useState<TestBalancePreview | null>(null),
    [cleanupReason, setCleanupReason] = useState(""),
    [cleanupConfirmed, setCleanupConfirmed] = useState(false),
    [collect, setCollect] = useState(false),
    [notice, setNotice] = useState("");
  const filters = useMemo(
    () => ({ status, search: query, limit: "20", offset: String(offset) }),
    [status, query, offset],
  );
  const summary = useAdminReport(
      loadSummary,
      summaryFilters,
      refreshKey + revision,
    ),
    requests = useAdminReport(
      withdrawalsApi.list,
      filters,
      refreshKey + revision,
    );
  const totals = summary.data;
  const direct = totals?.directClubReceipts === true;
  const legacy = Boolean(totals) && !direct;
  const tab = selectedTab ?? (direct ? "Pagamentos realizados" : "Pedidos");
  const clubOwesCompany = (totals?.outstandingCents ?? 0) < 0;
  const showDeductions = !!totals && (totals.gatewayFeeCents > 0 || totals.refundedCents > 0);
  const blockedCents = totals ? Math.max(0, totals.outstandingCents - totals.availableCents) : 0;
  const requestsClosed = totals?.canRequestToday === false;
  const allowedDays = totals?.withdrawalWeekdays;
  useEffect(() => {
    if (!token || owner || !legacy) return;
    let live = true;
    void run(async () => {
      const config = await financeApi.settings(token);
      if (live) setSettings(config);
    });
    return () => {
      live = false;
    };
  }, [token, refreshKey, owner, legacy]);
  const reload = async () => {
    setRevision((v) => v + 1);
  };
  function openCleanup() {
    if (!token) return;
    void run(async () => {
      const preview = await financeApi.previewCleanup(token);
      setCleanupReason("");
      setCleanupConfirmed(false);
      setCleanup(preview);
    });
  }
  const actions = (row: WithdrawalRequest) => (
    <AdminMenu
      disabled={busy}
      items={[
        { label: "Comprovantes e detalhes", onPress: () => setFiles(row) },
        ...(owner && row.status === "PENDING"
          ? [
              {
                label: "Marcar como pago",
                onPress: () => setSend(row),
              },
              {
                label: "Rejeitar pedido",
                danger: true,
                onPress: () => {
                  setCancel(row);
                  setReason("");
                },
              },
            ]
          : []),
      ]}
    />
  );
  return (
    <View style={{ gap: 20 }}>
      {direct && <ClubReceiptsSummary totals={totals} />}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {tabs.map((name) => (
          <AdminButton
            key={name}
            label={direct ? name === "Pedidos" ? "Pedidos de saque anteriores" : "Histórico de repasses" : name}
            primary={tab === name}
            onPress={() => setTab(name)}
          />
        ))}
        {direct && owner && <AdminButton label="Registrar repasse recebido" icon={Plus}
          disabled={!totals.companyCollectibleCents || summary.loading}
          onPress={() => setCollect(true)} />}
        {owner && <AdminButton label="Limpar valores de teste" icon={Trash2} variant="danger-outline" disabled={busy} onPress={openCleanup} />}
        {!owner && totals && !direct && <AdminButton
          label="Solicitar saque"
          icon={Plus}
          disabled={
            !settings ||
            !summary.data?.availableToRequestCents ||
            requestsClosed ||
            summary.loading
          }
          onPress={() => setCreate(true)}
        />}
      </View>
      {!!notice && <AdminNotice tone="success">{notice}</AdminNotice>}
      {!!(summary.error || error || requests.error) && (
        <AdminNotice tone="error">
          {summary.error || error || requests.error}
        </AdminNotice>
      )}
      {totals && !direct && <>
      <View style={{ gap: 10 }}>
        <Text heading accessibilityRole="header" style={{ color: colors.text, fontSize: 17, fontWeight: "600" }}>
          Divisão das vendas de ingressos
        </Text>
        <ReportMetrics items={[
          {
            label: "Valor bruto",
            value: totals ? money(totals.grossCents) : "—",
            hint: "Total pago pelos torcedores antes dos abatimentos",
          },
          {
            label: "Valor do time",
            value: totals ? money(totals.clubEarnedCents) : "—",
            hint: showDeductions ? "Bruto menos comissão, taxas e estornos" : "Bruto menos a comissão da empresa",
          },
          {
            label: "Comissão da empresa",
            value: totals ? money(totals.companyCents) : "—",
            hint: "Soma da comissão aplicada a cada pagamento",
          },
        ]} />
        {showDeductions && (
          <Text style={{ color: colors.muted, fontSize: 13 }}>
            {[
              totals.gatewayFeeCents > 0 && `Taxas de pagamento de ${money(totals.gatewayFeeCents)}`,
              totals.refundedCents > 0 && `Estornos de ${money(totals.refundedCents)}`,
            ].filter(Boolean).join(" · ")}
          </Text>
        )}
      </View>
      <View style={{ gap: 10 }}>
        <Text heading accessibilityRole="header" style={{ color: colors.text, fontSize: 17, fontWeight: "600" }}>
          Acerto e saques
        </Text>
        <ReportMetrics items={[
          {
            label: clubOwesCompany ? "Saldo a compensar pelo time" : "Falta repassar ao time",
            value: totals ? money(Math.abs(totals.outstandingCents)) : "—",
            hint: clubOwesCompany
              ? "Será descontado dos próximos repasses"
              : "Após descontar envios e acertar as vendas recebidas pelo time",
          },
          {
            label: requestsClosed ? "Saldo para o próximo dia de saque" : "Disponível para sacar hoje",
            value: totals ? money(totals.availableToRequestCents) : "—",
            hint: "Inclui vendas confirmadas hoje e desconta os pedidos em análise",
          },
          {
            label: "Pedidos em análise",
            value: totals ? money(totals.pendingCents) : "—",
            hint: totals ? `${totals.pendingCount} pedido(s) com valor reservado` : undefined,
          },
          {
            label: "Já pago ao time",
            value: totals ? money(totals.totalSentCents) : "—",
          },
        ]} />
        {blockedCents > 0 && (
          <Text style={{ color: colors.muted, fontSize: 13 }}>
            {money(blockedCents)} do saldo está em revisão ou com devolução em andamento.
          </Text>
        )}
      </View>
      {allowedDays && (
        <AdminNotice tone={requestsClosed ? "warning" : "neutral"}>
          {totals?.nextRequestDate
            ? `Saques fechados hoje. Próximo dia de saque · ${requestDateFormat.format(new Date(totals.nextRequestDate))}.`
            : "Saques abertos hoje."}
          {allowedDays.length === weekdays.length
            ? " A empresa permite pedidos todos os dias."
            : ` Dias permitidos · ${weekdays.filter((_, day) => allowedDays.includes(day)).join(", ")}.`}
        </AdminNotice>
      )}
      <AdminNotice>
        {owner
          ? "O pedido começa em análise. Faça a transferência no banco e marque como pago. Para recusar, rejeite o pedido e informe o motivo."
          : "O valor fica reservado enquanto o pedido está em análise. Acompanhe aqui o pagamento ou o motivo da rejeição."}
      </AdminNotice>
      </>}
      {summary.data &&
        summary.data.pendingCents > summary.data.availableCents && (
          <AdminNotice tone="warning">
            O saldo atual é menor que o total dos pedidos em análise.
            {owner ? " Confira o saldo antes de registrar o pagamento." : " Aguarde a conferência da empresa."}
          </AdminNotice>
        )}
      {tab === "Pagamentos realizados" ? (
        <PayoutHistory refreshKey={refreshKey + revision} onSaved={reload} />
      ) : (
        <>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "flex-end",
              gap: 12,
            }}
          >
            <View style={{ flexGrow: 1, flexBasis: 220 }}>
              <AdminField
                label="Buscar pedidos"
                value={search}
                onChange={setSearch}
                icon={Search}
                maxLength={100}
                placeholder="Favorecido, observação ou referência"
                onSubmitEditing={() => {
                  setOffset(0);
                  setQuery(search.trim());
                }}
              />
            </View>
            <View style={{ width: 180 }}>
              <AdminSelect
                label="Situação"
                value={status}
                onChange={(v) => {
                  setStatus(v);
                  setOffset(0);
                }}
                options={[
                  { value: "", label: "Todos" },
                  ...Object.entries(labels).map(([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
              />
            </View>
            <AdminButton
              label="Buscar"
              loading={requests.loading}
              onPress={() => {
                setOffset(0);
                setQuery(search.trim());
                if (query === search.trim()) void reload();
              }}
            />
          </View>
          {desktop ? (
            <AdminTable
              loading={requests.loading}
              minWidth={760}
              columns={[
                { label: "Pedido / favorecido", flex: 1.7 },
                { label: "Valor", width: 115 },
                { label: "Situação", width: 115 },
                { label: "Solicitado em", width: 150 },
                { label: "", width: 80 },
              ]}
              rows={(requests.data?.items || []).map((row) => ({
                id: row.id,
                cells: [
                  <View>
                    <Text
                      style={{
                        color: colors.text,
                        fontWeight: "600",
                        fontSize: 13,
                      }}
                    >
                      {row.recipient}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 11 }}>
                      {row.actor.name} · {row._count.attachments} comprovante(s)
                    </Text>
                  </View>,
                  <Text style={{ color: colors.text }}>
                    {money(row.amountCents)}
                  </Text>,
                  <AdminBadge
                    label={labels[row.status]}
                    tone={
                      row.status === "SENT"
                        ? "success"
                        : row.status === "PENDING"
                          ? "warning"
                          : "neutral"
                    }
                  />,
                  <Text style={{ color: colors.muted, fontSize: 11 }}>
                    {new Date(row.createdAt).toLocaleString("pt-BR")}
                  </Text>,
                  actions(row),
                ],
              }))}
              empty="Nenhum pedido de saque encontrado."
            />
          ) : (
            <View style={{ gap: 12 }}>
              {(requests.data?.items || []).map((row) => (
                <Panel key={row.id} style={{ gap: 10 }}>
                  <AdminBadge
                    label={labels[row.status]}
                    tone={
                      row.status === "PENDING"
                        ? "warning"
                        : row.status === "SENT"
                          ? "success"
                          : "neutral"
                    }
                  />
                  <Text style={{ color: colors.text, fontWeight: "600" }}>
                    {row.recipient} · {money(row.amountCents)}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>
                    {new Date(row.createdAt).toLocaleString("pt-BR")} ·{" "}
                    {row._count.attachments} comprovante(s)
                  </Text>
                  {actions(row)}
                </Panel>
              ))}
              {!requests.loading && !requests.data?.items.length && (
                <AdminNotice>Nenhum pedido encontrado.</AdminNotice>
              )}
            </View>
          )}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <AdminButton
              label="Anterior"
              disabled={requests.loading || offset === 0}
              onPress={() => setOffset(Math.max(0, offset - 20))}
            />
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {requests.data?.total || 0} pedido(s)
            </Text>
            <AdminButton
              label="Próxima"
              disabled={
                requests.loading || offset + 20 >= (requests.data?.total || 0)
              }
              onPress={() => setOffset(offset + 20)}
            />
          </View>
        </>
      )}
      {direct && owner && collect && (
        <CompanyTransferForm collectibleCents={totals.companyCollectibleCents}
          onClose={() => { setCollect(false); void reload(); }}
          onSaved={() => {
            setCollect(false);
            setTab("Pagamentos realizados");
            setNotice("Repasse registrado. O saldo da empresa foi atualizado.");
            void reload();
          }} />
      )}
      {!direct && !owner && create && settings && summary.data && (
        <WithdrawalCreateForm
          summary={summary.data}
          settings={settings}
          onClose={() => setCreate(false)}
          onSaved={async () => {
            setCreate(false);
            setTab("Pedidos");
            setStatus("PENDING");
            setOffset(0);
            setQuery("");
            setSearch("");
            setNotice("Pedido enviado para análise.");
            await reload();
          }}
        />
      )}
      {owner && send && summary.data && (
        <WithdrawalSendForm
          withdrawal={send}
          summary={summary.data}
          onClose={() => setSend(null)}
          onSaved={async () => {
            setSend(null);
            setTab("Pagamentos realizados");
            setNotice("Saque marcado como pago. Saldo atualizado.");
            await reload();
          }}
        />
      )}
      {files && (
        <Sheet
          visible
          title="Detalhes do pedido"
          onClose={() => {
            setFiles(null);
            void reload();
          }}
        >
          <Text style={{ color: colors.text, fontWeight: "600" }}>
            {files.recipient} · {money(files.amountCents)}
          </Text>
          <AdminBadge label={labels[files.status]} />
          {!!files.pixKey && (
            <Text selectable style={{ color: colors.muted }}>
              Destino: {files.pixKey}
            </Text>
          )}
          {!!files.notes && (
            <Text style={{ color: colors.muted }}>{files.notes}</Text>
          )}
          {!!files.resolutionReason && (
            <AdminNotice>{files.resolutionReason}</AdminNotice>
          )}
          <PayoutAttachments
            parent={{ withdrawalId: files.id }}
            readOnly={!owner || ["CANCELED", "VOIDED"].includes(files.status)}
          />
        </Sheet>
      )}
      {owner && cancel && (
        <Sheet
          visible
          title="Rejeitar pedido de saque"
          onClose={busy ? () => {} : () => setCancel(null)}
        >
          <AdminNotice>
            Ao rejeitar o pedido de {money(cancel.amountCents)}, você libera o valor reservado para o time.
          </AdminNotice>
          <AdminField
            label="Motivo da rejeição"
            value={reason}
            onChange={setReason}
            maxLength={500}
            multiline
          />
          {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
          <AdminButton
            variant="danger"
            label="Confirmar rejeição"
            loading={busy}
            disabled={reason.trim().length < 5}
            onPress={() =>
              void run(async () => {
                await withdrawalsApi.cancel(
                  token!,
                  cancel.id,
                  cancel.version,
                  reason.trim(),
                );
                setCancel(null);
                setStatus("CANCELED");
                setOffset(0);
                setNotice("Pedido rejeitado. Valor reservado liberado.");
                await reload();
              })
            }
          />
        </Sheet>
      )}
      {owner && cleanup && (
        <Sheet visible centered title="Limpar valores de teste" closeDisabled={busy} onClose={() => setCleanup(null)}>
          {cleanup.count ? <>
            <AdminNotice tone="warning">
              Os valores abaixo são de vendas cujos ingressos foram todos excluídos. Ao confirmar, eles saem do saldo de Repasses e Financeiro. Os pagamentos e a auditoria ficam no histórico.
            </AdminNotice>
            <ReportMetrics items={[
              { label: "Vendas para limpar", value: String(cleanup.count) },
              { label: "Valor bruto", value: money(cleanup.grossCents) },
              { label: "Valor do time", value: money(cleanup.clubCents) },
              { label: "Comissão da empresa", value: money(cleanup.companyCents) },
            ]} />
            <AdminField label="Motivo da limpeza" value={cleanupReason} onChange={setCleanupReason} maxLength={500} multiline required editable={!busy} />
            <AdminToggle checkbox label="Conferi que essas vendas eram de teste" value={cleanupConfirmed} onChange={setCleanupConfirmed} disabled={busy} />
            {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
            <AdminButton
              label="Confirmar limpeza"
              variant="danger"
              loading={busy}
              disabled={!cleanupConfirmed || cleanupReason.trim().length < 10}
              onPress={() => void run(async () => {
                if (!token) return;
                const result = await financeApi.cleanupTestBalance(token, cleanup.revision, cleanupReason.trim());
                setCleanup(null);
                setNotice(result.excluded ? "Valores de teste removidos do saldo." : "Os valores de teste já foram limpos.");
                await reload();
              })}
            />
          </> : <AdminNotice>Não há valores elegíveis para limpeza. Confira se todos os ingressos das vendas de teste foram excluídos.</AdminNotice>}
        </Sheet>
      )}
    </View>
  );
}

function ClubReceiptsSummary({ totals }: { totals: WithdrawalSummary }) {
  return (
    <View style={{ gap: 14 }}>
      <AdminNotice>O Pix do PagBank cai na conta do clube. O clube transfere a comissão à empresa pelo banco, e a empresa registra o recebimento aqui.</AdminNotice>
      <ReportMetrics items={[
        { label: "Valor bruto recebido pelo clube", value: money(totals.grossReceivedByClubCents), hint: "Total das vendas de ingressos recebidas pelo clube, antes dos abatimentos." },
        { label: "Valor do clube", value: money(totals.clubShareOnReceiptsCents), hint: "Bruto menos comissão, taxas e estornos dessas vendas." },
        { label: "A repassar à empresa", value: money(totals.companyDueCents), hint: "Saldo após os repasses já registrados e o acerto de créditos do clube." },
      ]} />
      <ReportMetrics items={[
        { label: "Comissão nas vendas do clube", value: money(totals.commissionOnClubReceiptsCents) },
        { label: "Já repassado à empresa", value: money(totals.totalPaidToCompanyCents) },
        ...(totals.clubGatewayFeeCents ? [{ label: "Taxas de pagamento", value: money(totals.clubGatewayFeeCents) }] : []),
        ...(totals.clubRefundedCents ? [{ label: "Estornos aos compradores", value: money(totals.clubRefundedCents) }] : []),
        ...(totals.outstandingCents > 0 ? [{ label: "Crédito do clube no acerto", value: money(totals.outstandingCents) }] : []),
      ]} />
      {totals.companyDueCents > totals.companyCollectibleCents && (
        <AdminNotice tone="warning">
          {money(totals.companyDueCents - totals.companyCollectibleCents)} do repasse aguarda conciliação ou estorno. O valor liberado para registrar é {money(totals.companyCollectibleCents)}.
        </AdminNotice>
      )}
    </View>
  );
}
