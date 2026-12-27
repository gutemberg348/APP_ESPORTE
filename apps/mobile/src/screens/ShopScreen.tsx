import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Pressable, Linking, AppState } from 'react-native';
import { ArrowLeft, ShoppingBag, Plus, Minus, ExternalLink } from 'lucide-react-native';
import type { Product, ProductPage, ShopSettings, ShopOrder, ShopOrdersPage } from '@nacional/shared/shop';
import { useSession } from '../providers/SessionProvider';
import { useTheme } from '../theme/ThemeProvider';
import { shopApi } from '../services/shop';
import { money, messageOf } from '../utils/format';
import { safeShopUrl, shopQuantityLimit, shopStatus } from '../utils/shop';
import { Text } from '../components/Typography';
import { Page, Panel, Button, Title } from '../components/ui';
import { Sheet } from '../components/Sheet';
import { PixCheckout } from '../components/PixCheckout';
import { AdminNotice, AdminButton } from '../components/admin/AdminControls';
import { ShopCheckoutForm, type CartLine } from '../components/shop/ShopCheckoutForm';
import { ShopCatalog } from '../components/shop/ShopCatalog';
import { ShopProductDetails } from '../components/shop/ShopProductDetails';
import { ShopOrderDetails } from '../components/shop/ShopOrderDetails';
export function ShopScreen({ onBack, productRequest, onProductRequestHandled }: {
  onBack: () => void; productRequest?: { id: string } | null; onProductRequestHandled?: () => void;
}) {
  const { token, demoMode } = useSession(), { colors } = useTheme();
  const [settings, setSettings] = useState<ShopSettings | null>(null), [catalog, setCatalog] = useState<ProductPage | null>(null), [orders, setOrders] = useState<ShopOrdersPage | null>(null);
  const [section, setSection] = useState<'catalog' | 'orders'>('catalog'), [search, setSearch] = useState(''), [category, setCategory] = useState(''), [filters, setFilters] = useState<Record<string, string>>({ offset: '0' }), [orderOffset, setOrderOffset] = useState(0);
  const [cart, setCart] = useState<CartLine[]>([]), [selected, setSelected] = useState<Product | null>(null), [cartOpen, setCartOpen] = useState(false), [checkout, setCheckout] = useState(false), [orderView, setOrderView] = useState<ShopOrder | null>(null), [cancelConfirm, setCancelConfirm] = useState(false);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [productLinkNotice, setProductLinkNotice] = useState('');
  const version = useRef(0), locked = useRef(false);
  const shownOrder = orders?.items.find((order) => order.id === orderView?.id) || orderView;
  const shownProduct = catalog?.items.find(product => product.id === selected?.id) || selected;
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  async function refreshOrders() { if (token && !demoMode) setOrders(await shopApi.orders(token, { offset: String(orderOffset) })); }
  async function load() {
    if (!token || demoMode) { setLoading(false); return; }
    const current = ++version.current; setLoading(true); setError('');
    try { const [fresh, products] = await Promise.all([shopApi.settings(token), shopApi.products(token, filters)]); if (current === version.current) { setSettings(fresh); setCatalog(products); } }
    catch (err) { if (current === version.current) setError(messageOf(err)); }
    finally { if (current === version.current) setLoading(false); }
  }
  useEffect(() => { void load(); return () => { version.current++; }; }, [token, filters]);
  useEffect(() => {
    if (!productRequest || !token || demoMode) return;
    const { id } = productRequest;
    const accessToken = token;
    let alive = true;
    setSection('catalog'); setSelected(null); setProductLinkNotice('');
    async function openProduct() {
      try {
        const [fresh, result] = await Promise.all([shopApi.settings(accessToken), shopApi.products(accessToken, { productId: id, limit: '1' })]);
        if (!alive) return;
        const product = result.items.find(row => row.id === id);
        if (!product || !fresh.enabled || fresh.mode !== 'INTERNAL') {
          setProductLinkNotice('Este produto não está mais disponível. Confira os demais itens na loja.');
          return;
        }
        setCatalog(page => page ? { ...page, items: page.items.map(row => row.id === product.id ? product : row) } : page);
        setSelected(product);
      } catch {
        if (alive) setProductLinkNotice('Não foi possível abrir o produto. Atualize a loja para consultar.');
      } finally { if (alive) onProductRequestHandled?.(); }
    }
    void openProduct();
    return () => { alive = false; };
  }, [productRequest, token, demoMode, onProductRequestHandled]);
  useEffect(() => {
    if (section !== 'orders' && !orderView) return;
    let alive = true, running = false;
    async function poll() { if (!token || demoMode || running || AppState.currentState !== 'active') return; running = true; try { const result = await shopApi.orders(token, { offset: String(orderOffset) }); if (alive) setOrders(result); } catch (err) { if (alive) setError(messageOf(err)); } finally { running = false; } }
    void poll(); const timer = setInterval(() => void poll(), 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [token, section, orderView?.id, orderOffset]);
  async function action(work: () => Promise<unknown>) { if (locked.current) return; locked.current = true; setBusy(true); setError(''); try { await work(); } catch (err) { setError(messageOf(err)); } finally { locked.current = false; setBusy(false); } }
  function add(product: Product, variantId: string, quantity: number) {
    const variant = product.variants.find((item) => item.id === variantId);
    if (!variant) return;
    const previous = cart.find((line) => line.variant.id === variantId), total = (previous?.quantity || 0) + quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > shopQuantityLimit(variant.available, previous?.quantity || 0, cartCount, cart.length)) return;
    setError('');
    setCart((lines) => previous ? lines.map((line) => line.variant.id === variantId ? { ...line, product, variant, quantity: total } : line) : [...lines, { product, variant, quantity }]); setSelected(null); setCartOpen(true);
  }
  const total = useMemo(() => cart.reduce((sum, line) => sum + line.product.priceCents * line.quantity, 0), [cart]);
  return <Page refreshing={loading} onRefresh={() => void load()}><View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}><AdminButton icon={ArrowLeft} iconOnly label="Voltar" variant="ghost" onPress={onBack} /><View style={{ flex: 1 }}><Title title={settings?.name || 'Loja oficial'} subtitle="Vista as cores da sua torcida." /></View></View><View style={{ flexDirection: 'row', gap: 8 }}><AdminButton label="Produtos" primary={section === 'catalog'} onPress={() => setSection('catalog')} /><AdminButton label="Meus pedidos" primary={section === 'orders'} onPress={() => setSection('orders')} /></View>
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}{demoMode && <AdminNotice>A loja está disponível para contas conectadas à API. A demonstração não cria pedidos.</AdminNotice>}
    {productRequest && <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 13 }}>Abrindo produto…</Text>}
    {!!productLinkNotice && <AdminNotice>{productLinkNotice}</AdminNotice>}
    {section === 'catalog' ? !settings ? <Text style={{ color: colors.muted }}>{loading ? 'Carregando loja…' : 'Não foi possível carregar a loja. Puxe para atualizar.'}</Text> : !settings.enabled ? <Panel style={{ gap: 12 }}><ShoppingBag size={32} color={colors.primary} /><Text style={{ color: colors.text, fontWeight: '700' }}>Estamos preparando a loja.</Text><Text style={{ color: colors.muted }}>Em breve os produtos estarão disponíveis. Seus pedidos anteriores continuam em Meus pedidos.</Text></Panel> : settings.mode === 'EXTERNAL' ? <Panel style={{ gap: 18 }}><ExternalLink size={32} color={colors.primary} /><Text heading style={{ color: colors.text, fontWeight: '700', fontSize: 22 }}>Nossa loja está a um toque.</Text><Text style={{ color: colors.muted, fontSize: 14 }}>Você será direcionado ao site da loja. Compra, entrega e atendimento serão tratados por lá.</Text><Button label="Visitar loja oficial" onPress={() => void action(async () => { const url = safeShopUrl(settings.externalUrl); if (!url) throw new Error('O link da loja não está configurado corretamente.'); await Linking.openURL(url); })} /></Panel> : <>
      <ShopCatalog catalog={catalog} search={search} category={category} loading={loading} cartCount={cartCount} cartTotal={total} onSearchChange={setSearch} onSearch={()=>setFilters({offset:'0',search:search.trim(),category})} onCategory={(value)=>{setCategory(value);setFilters({offset:'0',search:search.trim(),category:value});}} onProduct={product => { onProductRequestHandled?.(); setProductLinkNotice(''); setSelected(product); }} onCart={()=>setCartOpen(true)} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><AdminButton label="Anterior" disabled={loading || !Number(filters.offset || 0)} onPress={() => setFilters({ ...filters, offset: String(Math.max(0, Number(filters.offset) - 24)) })} /><AdminButton label="Próxima" disabled={loading || Number(filters.offset || 0) + 24 >= (catalog?.total || 0)} onPress={() => setFilters({ ...filters, offset: String(Number(filters.offset || 0) + 24) })} /></View>
    </> : <>{(orders?.items || []).map((order) => <Pressable accessibilityRole="button" accessibilityLabel={`Abrir pedido ${order.number}`} key={order.id} onPress={() => { setOrderView(order); setCancelConfirm(false); }}><Panel style={{ gap: 9 }}><View style={{ flexDirection: 'row', gap: 10, justifyContent: 'space-between' }}><Text style={{ color: colors.text, fontWeight: '600' }}>#{String(order.number).padStart(6, '0')}</Text><Text style={{ color: colors.text }}>{money(order.totalCents)}</Text></View><Text style={{ color: colors.primary, fontSize: 13 }}>{shopStatus[order.status]}</Text><Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12 }}>{order.items.map((item) => `${item.quantity} × ${item.productName}`).join(' · ')}</Text><Text style={{ color: colors.subtle, fontSize: 11 }}>Ver detalhes e acompanhar</Text></Panel></Pressable>)}{!orders?.items.length && <Text style={{ color: colors.muted }}>{orders ? 'Você ainda não tem pedidos por aqui.' : 'Consultando seus pedidos…'}</Text>}<View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><AdminButton label="Anterior" disabled={!orderOffset} onPress={() => setOrderOffset(Math.max(0, orderOffset - 20))} /><AdminButton label="Próxima" disabled={orderOffset + 20 >= (orders?.total || 0)} onPress={() => setOrderOffset(orderOffset + 20)} /></View></>}
    {shownProduct && <ShopProductDetails key={shownProduct.id} product={shownProduct} cart={cart} cartCount={cartCount}
      onClose={() => setSelected(null)} onAdd={(variantId, quantity) => add(shownProduct, variantId, quantity)} />}
    {cartOpen && <Sheet visible title="Meu carrinho" onClose={() => setCartOpen(false)}>{cart.map((line) => <View key={line.variant.id} style={{ gap: 10, paddingBottom: 14, borderBottomWidth: 1, borderColor: colors.border }}><Text style={{ color: colors.text, fontWeight: '600' }}>{line.product.name}</Text><Text style={{ color: colors.muted, fontSize: 12 }}>{line.variant.label} · {money(line.product.priceCents)} / unidade</Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 15 }}><AdminButton label="Diminuir quantidade" icon={Minus} iconOnly onPress={() => setCart((rows) => rows.flatMap((row) => row.variant.id !== line.variant.id ? [row] : row.quantity === 1 ? [] : [{ ...row, quantity: row.quantity - 1 }]))} /><Text style={{ color: colors.text }}>{line.quantity}</Text><AdminButton label="Aumentar quantidade" icon={Plus} iconOnly disabled={line.quantity >= Math.min(20, line.variant.available) || cart.reduce((sum, item) => sum + item.quantity, 0) >= 50} onPress={() => setCart((rows) => rows.map((row) => row.variant.id === line.variant.id ? { ...row, quantity: row.quantity + 1 } : row))} /><Text style={{ color: colors.text, flex: 1, textAlign: 'right' }}>{money(line.quantity * line.product.priceCents)}</Text></View></View>)}{!cart.length && <Text style={{ color: colors.muted }}>Seu carrinho está vazio.</Text>}<Text style={{ color: colors.text, fontWeight: '700', fontSize: 22 }}>{money(total)}</Text><Text style={{ color: colors.muted, fontSize: 12 }}>Frete calculado no próximo passo. Produtos no carrinho ainda não estão reservados.</Text><Button label="Continuar para entrega" disabled={!cart.length} onPress={() => { setCartOpen(false); setCheckout(true); }} /></Sheet>}
    {checkout && settings && <ShopCheckoutForm lines={cart} settings={settings} onClose={() => setCheckout(false)} onSaved={(order) => { setCheckout(false); setCart([]); setSection('orders'); setOrderOffset(0); setOrderView(order); setCancelConfirm(false); void refreshOrders().catch((err) => setError(messageOf(err))); }} />}
    {shownOrder && <Sheet visible title={`Pedido #${String(shownOrder.number).padStart(6, '0')}`} onClose={busy ? () => {} : () => { setOrderView(null); setCancelConfirm(false); }}><ShopOrderDetails order={shownOrder} onError={setError} />{settings?.pixEnabled && (shownOrder.status === 'PENDING' || shownOrder.intentId) && <PixCheckout key={shownOrder.id} shopOrderId={shownOrder.id} initialIntentId={shownOrder.intentId} onChanged={refreshOrders} />}{shownOrder.status === 'PENDING' && !settings?.pixEnabled && <AdminNotice>{settings?.paymentInstructions || 'Entre em contato com a loja para concluir o pagamento. O pedido será liberado quando o recebimento for confirmado.'}</AdminNotice>}{!!settings?.supportPhone && <Button secondary label="Falar com a loja" onPress={() => void action(() => Linking.openURL(`https://wa.me/55${settings.supportPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá! Quero atendimento sobre o pedido #${shownOrder.number}.`)}`))} />}{shownOrder.status === 'PENDING' && (cancelConfirm ? <><AdminNotice tone="warning">Deseja cancelar este pedido e liberar os produtos reservados?</AdminNotice><Button label="Confirmar cancelamento" loading={busy} onPress={() => void action(async () => { const fresh = await shopApi.cancel(token!, shownOrder.id); setOrderView(fresh); setCancelConfirm(false); await refreshOrders(); })} /><Button secondary label="Manter pedido" disabled={busy} onPress={() => setCancelConfirm(false)} /></> : <Button secondary label="Cancelar reserva" onPress={() => setCancelConfirm(true)} />)}{!!error && <AdminNotice tone="error">{error}</AdminNotice>}</Sheet>}
  </Page>;
}
