import React, { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { CircleAlert } from 'lucide-react-native';
import type { Product } from '@nacional/shared/shop';
import { useTheme } from '../../theme/ThemeProvider';
import { money } from '../../utils/format';
import { shopQuantityLimit } from '../../utils/shop';
import { AdminField, AdminSelect } from '../admin/AdminControls';
import { Sheet } from '../Sheet';
import { Text } from '../Typography';
import { Button } from '../ui';
import { ProductImage } from './ProductImage';
import type { CartLine } from './ShopCheckoutForm';

export function ShopProductDetails({ product, cart, cartCount, onClose, onAdd }: {
  product: Product; cart: CartLine[]; cartCount: number; onClose: () => void; onAdd: (variantId: string, quantity: number) => void;
}) {
  const { colors, isDark } = useTheme();
  const { width, height } = useWindowDimensions();
  const [variantId, setVariantId] = useState(() => product.variants.find(variant => variant.available > 0)?.id ?? product.variants[0]?.id ?? '');
  const [quantity, setQuantity] = useState('1');
  const [image, setImage] = useState(0);
  const variant = product.variants.find(value => value.id === variantId);
  const available = variant?.available ?? 0;
  const inCart = cart.find(line => line.variant.id === variantId)?.quantity ?? 0;
  const limit = shopQuantityLimit(available, inCart, cartCount, cart.length);
  const amount = Number(quantity);
  let warning = '';
  if (!available) warning = product.variants.some(value => value.available > 0)
    ? 'Escolha outro tamanho ou cor para continuar.' : 'Este produto está sem estoque no momento.';
  else if (!limit) warning = inCart >= available
    ? 'As unidades disponíveis desta opção já estão no seu carrinho.' : 'Você atingiu o limite do carrinho. Ajuste os itens para adicionar mais.';
  else if (!/^\d+$/.test(quantity) || amount < 1) warning = 'Informe uma quantidade a partir de 1.';
  else if (amount > limit) warning = `Você pode adicionar até ${limit} ${limit === 1 ? 'unidade' : 'unidades'} desta opção.`;

  const stockLabel = available === 0 ? 'Esgotado' : available <= 3 ? 'Últimas unidades' : 'Em estoque';
  const stockInk = available === 0 ? colors.danger : available <= 3 ? colors.gold : isDark ? '#86efac' : '#16744a';

  return <Sheet visible title={product.name} onClose={onClose}>
    {!!product.images[image] && <ProductImage uri={product.images[image]} label={product.name}
      style={{ width: '100%', height: Math.min(250, width * 0.6, height * 0.33), borderRadius: 14, backgroundColor: colors.soft }} />}
    {product.images.length > 1 && <View style={styles.thumbnails}>
      {product.images.map((url, index) => <Pressable key={index} accessibilityRole="button" accessibilityLabel={`Ver foto ${index + 1}`}
        accessibilityState={{ selected: image === index }} onPress={() => setImage(index)}>
        <ProductImage uri={url} label={product.name} style={{ width: 48, height: 48, borderWidth: 1, borderColor: image === index ? colors.primary : colors.border, borderRadius: 6 }} />
      </Pressable>)}
    </View>}
    <View style={styles.price}>
      <Text heading style={{ color: colors.primary, fontSize: 28, lineHeight: 39, fontWeight: '800' }}>{money(product.priceCents)}</Text>
      {product.compareAtCents !== null && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20, textDecorationLine: 'line-through' }}>{money(product.compareAtCents)}</Text>}
    </View>
    {!!product.description && <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 22 }}>{product.description}</Text>}
    {product.variants.length > 0 && <AdminSelect label="Tamanho / cor" value={variantId} onChange={setVariantId}
      options={product.variants.map(value => ({ value: value.id, label: value.label, description: value.available ? `${value.available} em estoque` : 'Esgotado' }))} />}
    <View style={[styles.stock, { backgroundColor: colors.surface, borderColor: colors.border }]} accessibilityLiveRegion="polite">
      <View style={[styles.badge, { backgroundColor: `${stockInk}18` }]}>
        <Text style={{ color: stockInk, fontWeight: '700', fontSize: 12, lineHeight: 17 }}>{stockLabel}</Text>
      </View>
      <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>
        {available === 0 ? 'Sem unidades disponíveis' : available === 1 ? '1 unidade disponível' : `${available} unidades disponíveis`}
        {inCart > 0 ? ` · ${inCart} no seu carrinho` : ''}
      </Text>
    </View>
    <View style={{ gap: 8 }}>
      {available > 0 && <AdminField label="Quantidade" value={quantity} onChange={setQuantity} keyboardType="number-pad" editable={limit > 0} />}
      {!!warning && <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[styles.warning, { backgroundColor: `${colors.gold}14`, borderColor: `${colors.gold}50` }]}>
        <CircleAlert size={17} color={colors.gold} />
        <Text style={{ color: colors.text, flex: 1, fontSize: 13, lineHeight: 19 }}>{warning}</Text>
      </View>}
    </View>
    <Button label={available ? 'Adicionar ao carrinho' : 'Esgotado'} disabled={!!warning} onPress={() => onAdd(variantId, amount)} />
  </Sheet>;
}

const styles = StyleSheet.create({
  thumbnails: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  price: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 12 },
  stock: { gap: 5, padding: 10, borderRadius: 9, borderWidth: 1 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 20 },
  warning: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 9, borderWidth: 1 },
});
