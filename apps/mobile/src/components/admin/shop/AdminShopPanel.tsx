import { ProductImage } from '../../shop/ProductImage';
import React, { useMemo, useState } from 'react';
import { View, Image } from 'react-native';
import { Plus, Package, Search } from 'lucide-react-native';
import type { Product, StockVariant } from '@nacional/shared/shop';
import { useTheme } from '../../../theme/ThemeProvider';
import { useSession } from '../../../providers/SessionProvider';
import { shopAdminApi } from '../../../services/shop';
import { money } from '../../../utils/format';
import { requestKey } from '../../../utils/payments';
import { shopDate } from '../../../utils/shop';
import { Text } from '../../Typography';
import { Panel } from '../../ui';
import { Sheet } from '../../Sheet';
import { AdminTable, AdminBadge, useDesktopAdmin } from '../AdminLayout';
import { AdminButton, AdminField, AdminSelect, AdminFormGrid, AdminNotice, AdminMenu } from '../AdminControls';
import { useAdminReport } from '../AdminReportControls';
import { ShopProductForm } from './ShopProductForm';
import { ShopSettingsPanel } from './ShopSettingsPanel';
import { ShopOrdersPanel } from './ShopOrdersPanel';
import { useShopAction } from './useShopAction';
const shopTabs = ['Produtos', 'Pedidos', 'Estoque', 'Frete', 'Configurações'] as const;
const shopSettingsLabels = { Frete: 'Frete e retirada', Configurações: 'Configurações da loja' };

export function AdminShopPanel({ refreshKey, onPayments }: { refreshKey: number; onPayments?: () => void }) {
  const [tab, setTab] = useState<typeof shopTabs[number]>('Produtos');
  const tabs = onPayments ? shopTabs : shopTabs.filter(name => name !== 'Pedidos');
  return <View style={{ gap: 20 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {tabs.map(name => <AdminButton key={name} label={!onPayments && (name === 'Frete' || name === 'Configurações') ? shopSettingsLabels[name] : name} primary={name === tab} onPress={() => setTab(name)} />)}
    </View>
    {tab === 'Produtos' && <ProductsPanel refreshKey={refreshKey} />}
    {tab === 'Pedidos' && onPayments && <ShopOrdersPanel refreshKey={refreshKey} onPayments={onPayments} />}
    {tab === 'Estoque' && <StockPanel refreshKey={refreshKey} />}
    {(tab === 'Frete' || tab === 'Configurações') && <ShopSettingsPanel key={tab} shipping={tab === 'Frete'} refreshKey={refreshKey} />}
  </View>;
}
function ProductsPanel({ refreshKey }: { refreshKey: number }) {
  const { token } = useSession(), { colors } = useTheme(), desktop = useDesktopAdmin();
  const [search, setSearch] = useState(''), [active, setActive] = useState(''), [category, setCategory] = useState(''), [filters, setFilters] = useState<Record<string, string>>({ offset: '0' }), [revision, setRevision] = useState(0), [edit, setEdit] = useState<Product | null | undefined>(), [archive, setArchive] = useState<Product | null>(null), [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const stable = useMemo(() => filters, [filters]), { data, error, loading } = useAdminReport(shopAdminApi.products, stable, refreshKey + revision), { busy, error: actionError, run } = useShopAction();
  const reload = async () => { setEdit(undefined); setArchive(null); setRevision((value) => value + 1); };
  const actions = (product: Product) => <AdminMenu disabled={busy} items={[{ label: 'Editar produto', onPress: () => setEdit(product) }, { label: 'Arquivar produto', danger: true, onPress: () => { setArchive(product); setReason(''); } }]} />;
  const productName = (product: Product) => <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>{product.images[0] ? <ProductImage uri={product.images[0]} label={product.name} style={{ width: 48, height: 48, borderRadius: 6 }} /> : <Package color={colors.subtle} size={32} />}<View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: colors.text, fontSize: 13, fontWeight: '500' }}>{product.name}</Text><Text style={{ color: colors.subtle, fontSize: 11 }}>{product.category} · {product.variants.length} variação(ões)</Text></View></View>;
  return <View style={{ gap: 18 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><Text style={{ color: colors.muted, fontSize: 13 }}>Organize os produtos, preços e variações da loja oficial.</Text><AdminButton label="Novo produto" primary icon={Plus} onPress={() => setEdit(null)} /></View><Panel style={{ gap: 14 }}><AdminFormGrid><AdminField label="Buscar produto" value={search} onChange={setSearch} placeholder="Nome ou SKU" icon={Search} grow /><AdminSelect label="Publicação" value={active} onChange={setActive} options={[{ value: '', label: 'Todos' }, { value: 'true', label: 'Ativos' }, { value: 'false', label: 'Pausados' }]} grow /><AdminSelect label="Categoria" value={category} onChange={setCategory} options={[{ value: '', label: 'Todas' }, ...(data?.categories || []).map((value) => ({ value, label: value }))]} grow /></AdminFormGrid><AdminButton label="Buscar" onPress={() => setFilters({ offset: '0', search: search.trim(), active, category })} /></Panel>{!!(error || actionError) && <AdminNotice tone="error">{error || actionError}</AdminNotice>}
    {!!notice && <AdminNotice tone="success">{notice}</AdminNotice>}
    {desktop ? <AdminTable columns={[{ label: 'Produto', flex: 2 }, { label: 'Preço', width: 120 }, { label: 'Disponível', width: 100 }, { label: 'Situação', width: 130 }, { label: '', width: 90 }]} loading={loading} rows={(data?.items || []).map((product) => ({ id: product.id, cells: [productName(product), <Text style={{ color: colors.text }}>{money(product.priceCents)}</Text>, <Text style={{ color: colors.text }}>{product.variants.filter((variant) => variant.active).reduce((sum, variant) => sum + variant.available, 0)}</Text>, <AdminBadge label={product.active ? 'Publicado' : 'Pausado'} tone={product.active ? 'success' : 'neutral'} />, actions(product)] }))} empty="Cadastre o primeiro produto para começar." /> : (data?.items || []).map((product) => <Panel key={product.id} style={{ gap: 12 }}>{productName(product)}<Text style={{ color: colors.text }}>{money(product.priceCents)}</Text><AdminBadge label={product.active ? 'Publicado' : 'Pausado'} tone={product.active ? 'success' : 'neutral'} />{actions(product)}</Panel>)}
    {!desktop && !data?.items.length && <Text style={{ color: colors.muted }}>{loading ? 'Carregando produtos…' : 'Cadastre seu primeiro produto.'}</Text>}<ShopPagination offset={Number(filters.offset || 0)} total={data?.total || 0} loading={loading} onChange={(offset) => setFilters({ ...filters, offset: String(offset) })} />
    {edit !== undefined && <ShopProductForm product={edit} onClose={() => setEdit(undefined)} onSaved={async (saved) => { setNotice(`Produto "${saved.name}" ${edit ? 'atualizado' : 'cadastrado'} com sucesso${saved.active ? '.' : ', ainda pausado no catálogo.'}`); await reload(); }} />}{archive && <Sheet visible title="Arquivar produto" onClose={busy ? () => {} : () => setArchive(null)}><AdminNotice tone="warning">{archive.name} sairá do catálogo. Pedidos, recebimentos e histórico de estoque serão preservados. Pedidos ainda não pagos poderão exigir devolução caso sejam pagos depois do arquivamento.</AdminNotice><AdminField label="Motivo" value={reason} onChange={setReason} editable={!busy} />{!!actionError && <AdminNotice tone="error">{actionError}</AdminNotice>}<AdminButton variant="danger" label="Confirmar arquivamento" loading={busy} disabled={reason.trim().length < 5} onPress={() => void run(async () => { await shopAdminApi.archive(token!, archive.id, archive.version, reason); await reload(); })} /></Sheet>}
  </View>;
}
function ShopPagination({ offset, total, loading, onChange }: { offset: number; total: number; loading: boolean; onChange: (value: number) => void }) {
  const { colors } = useTheme();
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><AdminButton label="Anterior" disabled={loading || !offset} onPress={() => onChange(Math.max(0, offset - 25))} /><Text style={{ color: colors.subtle, fontSize: 11 }}>{total} registros</Text><AdminButton label="Próxima" disabled={loading || offset + 25 >= total} onPress={() => onChange(offset + 25)} /></View>;
}
function StockPanel({ refreshKey }: { refreshKey: number }) {
  const { colors } = useTheme();
  const [mode, setMode] = useState('Saldos'), [search, setSearch] = useState(''), [filters, setFilters] = useState<Record<string, string>>({ offset: '0' }), [revision, setRevision] = useState(0), [adjust, setAdjust] = useState<StockVariant | null>(null);
  const stable = useMemo(() => filters, [filters]);
  const stock = useAdminReport(shopAdminApi.stock, stable, refreshKey + revision), history = useAdminReport(shopAdminApi.movements, stable, refreshKey + revision);
  return <View style={{ gap: 18 }}><View style={{ flexDirection: 'row', gap: 8 }}>{['Saldos', 'Movimentações'].map((name) => <AdminButton key={name} label={name} primary={mode === name} onPress={() => { setMode(name); setFilters({ ...filters, offset: '0' }); }} />)}</View><Panel style={{ gap: 12 }}><AdminField label="Produto ou SKU" value={search} onChange={setSearch} placeholder="Buscar no estoque" /><AdminButton label="Buscar" onPress={() => setFilters({ offset: '0', search: search.trim() })} /></Panel>{!!(stock.error || history.error) && <AdminNotice tone="error">{stock.error || history.error}</AdminNotice>}
    {mode === 'Saldos' ? <><Text style={{ color: colors.muted, fontSize: 12 }}>Físico é o saldo em mãos. Reservado aguarda pagamento. Disponível é o que ainda pode ser vendido.</Text><AdminTable minWidth={740} loading={stock.loading} columns={[{ label: 'Produto / SKU', flex: 2 }, { label: 'Físico', width: 70 }, { label: 'Reservado', width: 85 }, { label: 'Disponível', width: 95 }, { label: '', width: 100 }]} rows={(stock.data?.items || []).map((variant) => ({ id: variant.id, cells: [<View><Text style={{ color: colors.text, fontSize: 13 }}>{variant.product.name} · {variant.label}</Text><Text style={{ color: colors.subtle, fontSize: 11 }}>{variant.sku}{variant.product.archivedAt ? ' · arquivado' : !variant.active ? ' · pausado' : ''}</Text></View>, <Text style={{ color: colors.text }}>{variant.stock}</Text>, <Text style={{ color: colors.muted }}>{variant.reserved}</Text>, <AdminBadge label={String(variant.available)} tone={variant.available <= variant.lowStock ? 'warning' : 'success'} />, <AdminButton label="Ajustar" onPress={() => setAdjust(variant)} />] }))} empty="Nenhum produto no estoque." /><ShopPagination offset={Number(filters.offset || 0)} total={stock.data?.total || 0} loading={stock.loading} onChange={(offset) => setFilters({ ...filters, offset: String(offset) })} /></> : <><AdminTable minWidth={830} loading={history.loading} columns={[{ label: 'Produto', flex: 1.6 }, { label: 'Movimento', width: 110 }, { label: 'Saldo após', width: 90 }, { label: 'Motivo / responsável', flex: 2 }, { label: 'Data', width: 150 }]} rows={(history.data || []).map((movement) => ({ id: movement.id, cells: [<View><Text style={{ color: colors.text, fontSize: 13 }}>{movement.variant.product.name}</Text><Text style={{ color: colors.subtle, fontSize: 11 }}>{movement.variant.label} · {movement.variant.sku}</Text></View>, <Text style={{ color: movement.quantity > 0 ? colors.primary : colors.danger }}>{movement.quantity > 0 ? '+' : ''}{movement.quantity}</Text>, <Text style={{ color: colors.text }}>{movement.balanceAfter}</Text>, <View><Text style={{ color: colors.text, fontSize: 12 }}>{movement.reason}</Text><Text style={{ color: colors.subtle, fontSize: 11 }}>{movement.actor.name}</Text></View>, <Text style={{ color: colors.muted, fontSize: 11 }}>{shopDate(movement.createdAt)}</Text>] }))} empty="Nenhuma movimentação registrada." /><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><AdminButton label="Anterior" disabled={!Number(filters.offset || 0)} onPress={() => setFilters({ ...filters, offset: String(Math.max(0, Number(filters.offset) - 25)) })} /><AdminButton label="Próxima" disabled={history.loading || (history.data?.length || 0) < 25} onPress={() => setFilters({ ...filters, offset: String(Number(filters.offset || 0) + 25) })} /></View></>}
    {adjust && <StockAdjustment variant={adjust} onClose={() => setAdjust(null)} onSaved={async () => { setAdjust(null); setRevision((value) => value + 1); }} />}
  </View>;
}
function StockAdjustment({ variant, onClose, onSaved }: { variant: StockVariant; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const { token } = useSession(), { busy, error, run } = useShopAction();
  const [direction, setDirection] = useState('IN'), [quantity, setQuantity] = useState(''), [reason, setReason] = useState(''), [key] = useState(requestKey);
  return <Sheet visible title={`Ajustar estoque · ${variant.sku}`} onClose={busy ? () => {} : onClose}><AdminNotice>{variant.product.name} · {variant.label}. Estoque físico: {variant.stock}. Reservado: {variant.reserved}.</AdminNotice><AdminSelect label="Tipo de movimentação" value={direction} onChange={setDirection} options={[{ value: 'IN', label: 'Entrada de unidades' }, { value: 'OUT', label: 'Baixa de unidades' }]} disabled={busy} /><AdminField label="Quantidade" value={quantity} onChange={setQuantity} keyboardType="number-pad" required editable={!busy} /><AdminField label="Motivo" value={reason} onChange={setReason} placeholder="Compra de mercadoria, avaria, devolução recebida…" multiline required editable={!busy} />{!!error && <AdminNotice tone="error">{error}</AdminNotice>}<AdminButton primary label="Registrar movimentação" loading={busy} disabled={!quantity || reason.trim().length < 5} onPress={() => void run(async () => { if (!/^\d+$/.test(quantity) || Number(quantity) < 1) throw new Error('Informe uma quantidade inteira maior que zero.'); await shopAdminApi.adjustStock(token!, { variantId: variant.id, version: variant.version, quantity: Number(quantity) * (direction === 'OUT' ? -1 : 1), reason: reason.trim(), requestKey: key }); await onSaved(); })} /></Sheet>;
}
