import React, { useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { ArrowDown, ArrowUp, Eye, ImagePlus, Pencil, Plus, Trash2, Type } from 'lucide-react-native';
import type { NewsContentBlock } from '@nacional/shared/types';
import { useTheme } from '../../theme/ThemeProvider';
import { NewsBody } from '../NewsBody';
import { ProductImage } from '../shop/ProductImage';
import { Text, TextInput } from '../Typography';
import { AdminButton, AdminField } from './AdminControls';

const maxText = 15000;
const maxImages = 12;
const maxBlocks = 40;
type EditorBlock = { id: number; content: NewsContentBlock };

export function useNewsContent(initial: NewsContentBlock[], fallback: string) {
  const lastId = useRef(initial.length || 1);
  const [blocks, setBlocks] = useState<EditorBlock[]>(() => (initial.length ? initial : [{ type: 'paragraph' as const, text: fallback }])
    .map((content, index) => ({ id: index + 1, content })));
  const append = (content: NewsContentBlock) => {
    const id = ++lastId.current;
    setBlocks(current => [...current, { id, content }]);
  };
  const cleaned = blocks.flatMap<NewsContentBlock>(({ content }) => {
    if (content.type === 'image') return [{ ...content, caption: content.caption.trim() }];
    const text = content.text.trim();
    return text ? [{ ...content, text }] : [];
  });
  const body = cleaned.map(content => content.type === 'image' ? '' : content.text).filter(Boolean).join('\n\n');
  return { blocks, setBlocks, append, cleaned, body };
}

export function NewsContentEditor({ editor, onImage, onReplaceImage, disabled, uploadingImage }: {
  editor: ReturnType<typeof useNewsContent>;
  onImage: () => void;
  onReplaceImage: (id: number) => void;
  disabled: boolean;
  uploadingImage: boolean;
}) {
  const { colors } = useTheme();
  const [preview, setPreview] = useState(false);
  const [focused, setFocused] = useState<number | null>(null);
  const { blocks, setBlocks, append, cleaned, body } = editor;
  const canAdd = blocks.length < maxBlocks;
  const imageCount = blocks.filter(({ content }) => content.type === 'image').length;

  function change(id: number, content: NewsContentBlock) {
    setBlocks(current => current.map(block => block.id === id ? { id, content } : block));
  }

  function move(index: number, offset: number) {
    setBlocks(current => {
      const items = current.slice();
      const [item] = items.splice(index, 1);
      if (item) items.splice(index + offset, 0, item);
      return items;
    });
  }

  return <View style={[styles.editor, { backgroundColor: colors.soft, borderColor: colors.border }]}>
    <View style={styles.toolbar}>
      <View style={styles.title}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>Corpo da notícia</Text>
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>Organize o texto, os subtítulos e as fotos na ordem da leitura.</Text>
      </View>
      <AdminButton label={preview ? 'Voltar à edição' : 'Prévia da matéria'} icon={preview ? Pencil : Eye}
        size="small" onPress={() => setPreview(!preview)} disabled={disabled} />
    </View>
    {preview ? <View style={[styles.block, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {cleaned.length ? <NewsBody body={body} blocks={cleaned} /> : <Text style={{ color: colors.muted }}>Escreva a matéria para ver a prévia.</Text>}
    </View> : <>
      {blocks.map(({ id, content }, index) => <View key={id} style={[styles.block, {
        backgroundColor: colors.surface, borderColor: focused === id ? colors.primary : colors.border,
      }]}>
        <View style={styles.blockHeader}>
          <Text style={{ flex: 1, color: colors.muted, fontSize: 12, fontWeight: '600' }}>
            {content.type === 'image' ? 'Foto' : content.type === 'heading' ? 'Subtítulo' : 'Texto'}
          </Text>
          <View style={styles.actions}>
            <AdminButton label={`Mover bloco ${index + 1} para cima`} icon={ArrowUp} iconOnly size="small" variant="ghost"
              onPress={() => move(index, -1)} disabled={disabled || index === 0} />
            <AdminButton label={`Mover bloco ${index + 1} para baixo`} icon={ArrowDown} iconOnly size="small" variant="ghost"
              onPress={() => move(index, 1)} disabled={disabled || index === blocks.length - 1} />
            <AdminButton label={`Remover bloco ${index + 1}`} icon={Trash2} iconOnly size="small" variant="ghost"
              onPress={() => setBlocks(current => current.filter(block => block.id !== id))} disabled={disabled || blocks.length === 1} />
          </View>
        </View>
        {content.type === 'image' ? <>
          <View style={styles.image}>
            <ProductImage uri={content.url} label="Foto da matéria" style={{ width: 100, height: 72, borderRadius: 7, backgroundColor: colors.soft }} />
            <AdminButton label="Trocar foto da matéria" icon={ImagePlus} size="small" disabled={disabled} onPress={() => onReplaceImage(id)} />
          </View>
          <AdminField label="Legenda da foto" value={content.caption} maxLength={250} editable={!disabled}
            onChange={caption => change(id, { ...content, caption })} placeholder="Opcional" />
        </> : <TextInput value={content.text} editable={!disabled} multiline={content.type === 'paragraph'}
          accessibilityLabel={content.type === 'heading' ? `Subtítulo do bloco ${index + 1}` : `Texto da notícia${index ? ` (${index + 1})` : ''}`}
          placeholder={content.type === 'heading' ? 'Escreva o subtítulo' : 'Escreva aqui…'} placeholderTextColor={colors.subtle}
          maxLength={content.type === 'heading' ? 140 : maxText}
          onFocus={() => setFocused(id)} onBlur={() => setFocused(null)}
          onChangeText={text => change(id, { ...content, text })}
          style={[styles.input, { color: colors.text }, content.type === 'paragraph' && styles.textarea]} />}
      </View>)}
      <View style={styles.actions}>
        <AdminButton label="Adicionar texto" icon={Plus} size="small" disabled={disabled || !canAdd} onPress={() => append({ type: 'paragraph', text: '' })} />
        <AdminButton label="Adicionar subtítulo" icon={Type} size="small" disabled={disabled || !canAdd} onPress={() => append({ type: 'heading', text: '' })} />
        <AdminButton label="Inserir foto" icon={ImagePlus} size="small" loading={uploadingImage}
          disabled={disabled || !canAdd || imageCount >= maxImages} onPress={onImage} />
      </View>
      <Text style={{ color: body.length > maxText ? colors.danger : colors.muted, fontSize: 12, lineHeight: 17 }}>
        {body.length.toLocaleString('pt-BR')} / 15.000 caracteres · {imageCount} / {maxImages} fotos
      </Text>
    </>}
  </View>;
}

const styles = StyleSheet.create({
  editor: { padding: 12, borderRadius: 12, borderWidth: 1, gap: 10 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9 },
  title: { flex: 1, minWidth: 168, gap: 3 },
  block: { padding: 10, borderRadius: 9, borderWidth: 1, gap: 6 },
  blockHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  image: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  input: { fontSize: 15, lineHeight: 22, padding: 4, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as object : {}) },
  textarea: { minHeight: 152, textAlignVertical: 'top', ...(Platform.OS === 'web' ? { resize: 'vertical' } as object : {}) },
});
