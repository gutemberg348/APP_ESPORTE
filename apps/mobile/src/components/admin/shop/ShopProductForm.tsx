import React, { useRef, useState } from "react";
import { View } from "react-native";
import { Plus, Shuffle, Trash2 } from "lucide-react-native";
import type { Product } from "@nacional/shared/shop";
import { centsInput } from "@nacional/shared/forms";
import { useSession } from "../../../providers/SessionProvider";
import { useTheme } from "../../../theme/ThemeProvider";
import { shopAdminApi } from "../../../services/shop";
import { parseAmount } from "../../../utils/payments";
import { Text } from "../../Typography";
import { Sheet } from "../../Sheet";
import { AdminButton, AdminField, AdminToggle, AdminFormGrid, AdminNotice } from "../AdminControls";
import { AdminOptions } from "../AdminOptions";
import { ProductPhotosField } from "./ProductPhotosField";
import { useShopAction } from "./useShopAction";

type VariantDraft = {
  key: string;
  id?: string;
  sku: string;
  label: string;
  stock: string;
  lowStock: string;
  active: boolean;
};
const sizes = ["PP", "P", "M", "G", "GG", "XG"];
const variantDraft = (key: string, label = "Único"): VariantDraft => ({ key, label, sku: "", stock: "0", lowStock: "5", active: true });

function integer(value: string, label: string, min = 0) {
  if (!/^\d+$/.test(value) || Number(value) < min)
    throw new Error("Confira o campo " + label + ". Use um número inteiro" + (min ? " maior que zero." : "."));
  return Number(value);
}

export function ShopProductForm({ product, onClose, onSaved }: {
  product: Product | null;
  onClose: () => void;
  onSaved: (saved: Product) => Promise<unknown>;
}) {
  const { token } = useSession();
  const { colors } = useTheme();
  const { busy, error, run } = useShopAction();
  const [uploadingImages, setUploadingImages] = useState(false);
  const blocked = busy || uploadingImages;
  const counter = useRef(0);
  const [name, setName] = useState(product?.name || "");
  const [description, setDescription] = useState(product?.description || "");
  const [category, setCategory] = useState(product?.category || "");
  const [price, setPrice] = useState(product ? centsInput(product.priceCents) : "");
  const [compare, setCompare] = useState(product?.compareAtCents ? centsInput(product.compareAtCents) : "");
  const [cost, setCost] = useState(centsInput(product?.costCents || 0));
  const [images, setImages] = useState(product?.images || []);
  const [active, setActive] = useState(product?.active ?? true);
  const [featured, setFeatured] = useState(product?.featured || false);
  const [weight, setWeight] = useState(String(product?.weightGrams || 300));
  const [width, setWidth] = useState(String(product?.widthCm || 20));
  const [height, setHeight] = useState(String(product?.heightCm || 5));
  const [length, setLength] = useState(String(product?.lengthCm || 25));
  const [variants, setVariants] = useState<VariantDraft[]>(() => product?.variants.map(variant => ({
    key: variant.id, id: variant.id, sku: variant.sku, label: variant.label, stock: String(variant.stock),
    lowStock: String(variant.lowStock), active: variant.active,
  })) || [variantDraft("first")]);

  function change(key: string, patch: Partial<VariantDraft>) {
    setVariants(rows => rows.map(row => row.key === key ? { ...row, ...patch } : row));
  }
  function addSize(size: string) {
    const draft = variantDraft("size-" + (++counter.current), size);
    setVariants(rows => {
      if (rows.length >= 50 || (size && rows.some(row => row.label.trim().toUpperCase() === size))) return rows;
      const first = rows[0];
      if (rows.length === 1 && first && !first.id && !first.sku && first.label === "Único") {
        return [{ ...first, label: size }];
      }
      return [...rows, draft];
    });
  }
  async function generate(variant: VariantDraft) {
    if (!token || blocked) return;
    await run(async () => {
      const { sku } = await shopAdminApi.generateSku(token, variants.map(item => item.sku.trim()).filter(Boolean));
      change(variant.key, { sku });
    });
  }

  async function save() {
    if (!token) throw new Error("Entre novamente para salvar o produto.");
    if (name.trim().length < 2) throw new Error("Informe o nome do produto.");
    if (!price.trim()) throw new Error("Informe o preço de venda.");
    if (variants.some(variant => !variant.label.trim())) throw new Error("Informe o nome de cada tamanho ou modelo.");
    const usedSkus = variants.map(variant => variant.sku.trim().toUpperCase()).filter(Boolean);
    if (new Set(usedSkus).size !== usedSkus.length) throw new Error("Use um código diferente para cada tamanho ou modelo.");
    const data = {
      ...(product ? { id: product.id, version: product.version } : {}),
      name: name.trim(), description: description.trim(), category: category.trim() || "Geral",
      images: images.map(image => image.trim()).filter(Boolean),
      priceCents: parseAmount(price, true), compareAtCents: compare ? parseAmount(compare, true) : null,
      costCents: parseAmount(cost || "0,00", true), active, featured,
      weightGrams: integer(weight, "Peso", 1), widthCm: integer(width, "Largura", 1),
      heightCm: integer(height, "Altura", 1), lengthCm: integer(length, "Comprimento", 1),
    };
    const rows = variants.map(variant => ({
      ...(variant.id ? { id: variant.id } : { initialStock: integer(variant.stock, "Estoque inicial") }),
      sku: variant.sku.trim().toUpperCase(),
      label: variant.label.trim(), active: variant.active, lowStock: integer(variant.lowStock, "Alerta de estoque"),
    }));
    for (const row of rows) {
      if (row.sku) continue;
      const { sku } = await shopAdminApi.generateSku(token, usedSkus);
      row.sku = sku;
      usedSkus.push(sku);
    }
    const saved = await shopAdminApi.saveProduct(token, { ...data, variants: rows });
    await onSaved(saved);
  }

  return <Sheet visible editor title={product ? "Editar produto" : "Novo produto"}
    description="Cadastre o nome, o preço, as fotos e o estoque por tamanho." onClose={onClose} closeDisabled={blocked}
    footer={<>
      {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
      <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
        <AdminButton label="Cancelar" disabled={blocked} onPress={onClose} />
        <AdminButton primary label="Salvar produto" loading={busy} disabled={blocked} onPress={() => void run(save)} />
      </View>
    </>}>
    <AdminField label="Nome do produto" required value={name} onChange={setName} placeholder="Ex.: Camisa oficial" maxLength={150} editable={!blocked} />
    <AdminFormGrid>
      <AdminField label="Preço de venda" required prefix="R$" value={price} onChange={setPrice} placeholder="0,00" numeric editable={!blocked} />
      <AdminField label="Categoria" value={category} onChange={setCategory} placeholder="Ex.: Camisas" maxLength={80} editable={!blocked} />
    </AdminFormGrid>
    <ProductPhotosField images={images} onChange={setImages} disabled={blocked} onBusyChange={setUploadingImages} />
    <View style={{ gap: 10 }}>
      <Text heading style={{ color: colors.text, fontSize: 16, fontWeight: "700" }}>Tamanhos e estoque</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {sizes.map(size => <AdminButton key={size} label={size} icon={Plus} size="small"
          disabled={blocked || variants.length >= 50 || variants.some(variant => variant.label.trim().toUpperCase() === size)}
          onPress={() => addSize(size)} />)}
        <AdminButton label="Outro tamanho" icon={Plus} size="small" disabled={blocked || variants.length >= 50} onPress={() => addSize("")} />
      </View>
      {variants.map(variant => <View key={variant.key} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, gap: 8 }}>
        <AdminFormGrid>
          <AdminField label="Tamanho ou modelo" value={variant.label} onChange={label => change(variant.key, { label })}
            required maxLength={100} placeholder="Ex.: M ou Único" editable={!blocked} />
          <AdminField label={variant.id ? "Estoque atual" : "Estoque inicial"} value={variant.stock}
            onChange={stock => change(variant.key, { stock })} keyboardType="number-pad" editable={!blocked && !variant.id}
            hint={variant.id ? "Use a aba Estoque para entradas e baixas." : undefined} />
        </AdminFormGrid>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "flex-start" }}>
          <View style={{ flex: 1, minWidth: 180 }}>
            <AdminOptions title="Código e alerta de estoque" description={variant.sku || "O código é gerado ao salvar."}>
              <AdminFormGrid>
                <AdminField label="Código (SKU)" value={variant.sku}
                  onChange={sku => change(variant.key, { sku: sku.toUpperCase() })}
                  autoCapitalize="characters" maxLength={80} editable={!blocked} />
                <AdminField label="Alerta de estoque" value={variant.lowStock} onChange={lowStock => change(variant.key, { lowStock })}
                  keyboardType="number-pad" editable={!blocked} />
              </AdminFormGrid>
              <AdminButton label="Gerar código" icon={Shuffle} size="small" disabled={blocked} onPress={() => void generate(variant)} />
              <AdminToggle label="Tamanho disponível para venda" value={variant.active} onChange={value => change(variant.key, { active: value })} disabled={blocked} />
            </AdminOptions>
          </View>
          {!variant.id && variants.length > 1 && <AdminButton label={"Remover " + (variant.label || "variação")} icon={Trash2}
            iconOnly variant="ghost" disabled={blocked} onPress={() => setVariants(rows => rows.filter(row => row.key !== variant.key))} />}
        </View>
      </View>)}
    </View>
    <AdminToggle label="Disponível na loja" value={active} onChange={setActive} disabled={blocked} />
    <AdminOptions title="Descrição, preço anterior e frete">
      <AdminField label="Descrição" value={description} onChange={setDescription} multiline
        placeholder="Material, cuidados e detalhes" maxLength={4000} editable={!blocked} />
      <AdminToggle label="Destacar no catálogo" value={featured} onChange={setFeatured} disabled={blocked} />
      <AdminFormGrid>
        <AdminField label="Preço anterior" prefix="R$" value={compare} onChange={setCompare} numeric editable={!blocked} />
        <AdminField label="Custo interno" prefix="R$" value={cost} onChange={setCost} numeric editable={!blocked} />
      </AdminFormGrid>
      <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>Confira as medidas do produto embalado para calcular o frete.</Text>
      <AdminFormGrid>
        <AdminField label="Peso em gramas" value={weight} onChange={setWeight} keyboardType="number-pad" editable={!blocked} />
        <AdminField label="Largura em cm" value={width} onChange={setWidth} keyboardType="number-pad" editable={!blocked} />
        <AdminField label="Altura em cm" value={height} onChange={setHeight} keyboardType="number-pad" editable={!blocked} />
        <AdminField label="Comprimento em cm" value={length} onChange={setLength} keyboardType="number-pad" editable={!blocked} />
      </AdminFormGrid>
    </AdminOptions>
  </Sheet>;
}
