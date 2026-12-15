import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ChevronDown, FilePlus, ImagePlus, Pencil } from 'lucide-react-native';
import type { AdminNewsArticle, NewsFields } from '@nacional/shared/types';
import { SHOP_IMAGE_MAX_BYTES, SHOP_IMAGE_MIME_TYPES } from '@nacional/shared/shop-media';
import { newsApi } from '../../services/news';
import { shopAdminApi } from '../../services/shop';
import { pickUploadFile } from '../../services/upload-file';
import { useTheme } from '../../theme/ThemeProvider';
import { messageOf } from '../../utils/format';
import { NewsCover } from '../NewsCover';
import { Sheet } from '../Sheet';
import { Text } from '../Typography';
import { AdminButton, AdminField, AdminNotice, AdminSection } from './AdminControls';
import { NewsContentEditor, useNewsContent } from './NewsContentEditor';

const blank: NewsFields = { title: '', summary: '', body: '', imageUrl: null, videoUrl: null };
const summaryFromBody = (body: string) => {
  const text = body.trim().replace(/\s+/g, ' ');
  if (text.length <= 180) return text;
  const excerpt = text.slice(0, 179);
  return (excerpt.replace(/\s+\S*$/, '') || excerpt) + '…';
};

function NewsEditor({ original, token, onClose, onSaved }: {
  original: AdminNewsArticle | null;
  token: string;
  onClose: () => void;
  onSaved: (published: boolean) => void;
}) {
  const { colors } = useTheme();
  const [form, setForm] = useState<NewsFields>(original || blank);
  const editor = useNewsContent(original?.contentBlocks ?? [], original?.body ?? '');
  const [extra, setExtra] = useState(Boolean(original?.videoUrl));
  const [error, setError] = useState('');
  const [working, setWorking] = useState<'cover' | 'article' | 'publish' | 'draft' | number | null>(null);
  const lock = useRef(false);
  const change = <K extends keyof NewsFields,>(key: K, value: NewsFields[K]) => setForm(current => ({ ...current, [key]: value }));
  const summary = form.summary.trim() || summaryFromBody(editor.body);

  async function upload(target: 'cover' | 'article' | number) {
    if (lock.current) return;
    lock.current = true; setWorking(target); setError('');
    try {
      const file = await pickUploadFile({ types: SHOP_IMAGE_MIME_TYPES, maxBytes: SHOP_IMAGE_MAX_BYTES, tooLarge: 'Selecione uma foto de até 5 MB.', unsupported: 'Selecione uma foto JPG, PNG ou WebP.' });
      if (!file) return;
      const result = await shopAdminApi.uploadImage(token, { mimeType: file.mimeType, base64: file.base64 });
      if (target === 'cover') change('imageUrl', result.url);
      else if (target === 'article') editor.append({ type: 'image', url: result.url, caption: '' });
      else editor.setBlocks(blocks => blocks.map(block => block.id === target && block.content.type === 'image'
        ? { ...block, content: { ...block.content, url: result.url } } : block));
    } catch (err) { setError(messageOf(err)); }
    finally { lock.current = false; setWorking(null); }
  }

  async function save(published: boolean) {
    if (lock.current) return;
    const { title, imageUrl, videoUrl } = form;
    const { body, cleaned } = editor;
    if (title.trim().length < 3 || body.length < 10 || !cleaned.some(block => block.type === 'paragraph') || summary.length < 5) {
      setError('Preencha o título e o texto da notícia. Se editar o resumo, use pelo menos cinco caracteres.'); return;
    }
    if (body.length > 15000) { setError('Reduza o texto da matéria para até 15.000 caracteres.'); return; }
    if (published && !imageUrl?.trim() && !videoUrl?.trim()) {
      setError('Adicione uma foto ou um vídeo de capa para publicar.'); return;
    }
    lock.current = true; setWorking(published ? 'publish' : 'draft'); setError('');
    try {
      await newsApi.save(token, { title, summary, body, contentBlocks: cleaned, imageUrl: imageUrl?.trim() || null, videoUrl: videoUrl?.trim() || null, published }, original);
      onSaved(published);
    } catch (err) { setError(messageOf(err)); }
    finally { lock.current = false; setWorking(null); }
  }

  return <Sheet visible editor title={original ? 'Editar notícia' : 'Nova notícia'}
    onClose={onClose} closeDisabled={!!working}
    footer={<>
      {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 9 }}>
      <AdminButton label={original?.publishedAt ? 'Salvar e retirar do ar' : 'Salvar rascunho'} loading={working === 'draft'}
        disabled={!!working} onPress={() => void save(false)} />
      <AdminButton primary label={original?.publishedAt ? 'Salvar alterações' : 'Publicar notícia'} loading={working === 'publish'}
        disabled={!!working} onPress={() => void save(true)} />
      </View>
    </>}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 13, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.soft }}>
      <View style={{ width: 56, height: 66, borderRadius: 9, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }}>
        {form.imageUrl ? <NewsCover item={form} play={false} /> : <ImagePlus size={24} color={colors.primary} />}
      </View>
      <View style={{ flex: 1, minWidth: 124, gap: 5 }}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>Capa da notícia</Text>
        <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>Prefira uma foto vertical para o feed.</Text>
      </View>
      <AdminButton label={form.imageUrl ? 'Trocar capa' : 'Enviar foto de capa'} size="small" onPress={() => void upload('cover')}
        loading={working === 'cover'} disabled={!!working} />
    </View>
    <AdminField label="Título" required value={form.title} onChange={value => change('title', value)} placeholder="Escreva a manchete" maxLength={100} editable={!working} />
    <NewsContentEditor editor={editor} onImage={() => void upload('article')} onReplaceImage={id => void upload(id)}
      disabled={!!working} uploadingImage={working === 'article'} />
    <AdminButton label={extra ? 'Recolher resumo e links de mídia' : 'Editar resumo ou usar link de mídia'} icon={ChevronDown}
      onPress={() => setExtra(value => !value)} disabled={!!working} />
    {extra && <>
      <AdminField label="Resumo do feed" value={form.summary} onChange={value => change('summary', value)} maxLength={180}
        placeholder={summary || 'Gerado a partir do início da matéria'} hint="Deixe em branco para usar o início da matéria." multiline editable={!working} />
      <AdminField label="Link da foto" value={form.imageUrl || ''} onChange={value => change('imageUrl', value || null)} maxLength={2048}
        autoCapitalize="none" autoCorrect={false} editable={!working} hint="Use um endereço HTTPS para uma foto externa." />
      <AdminField label="Link do vídeo" value={form.videoUrl || ''} onChange={value => change('videoUrl', value || null)}
        maxLength={2048} autoCapitalize="none" autoCorrect={false} editable={!working} hint="Use um link HTTPS direto para um arquivo MP4." />
    </>}
  </Sheet>;
}

export function AdminNewsPanel({ token, refreshKey }: { token: string; refreshKey: number }) {
  const { colors } = useTheme();
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<{ items: AdminNewsArticle[]; hasNext: boolean }>();
  const [editor, setEditor] = useState<AdminNewsArticle | null | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let current = true;
    setLoading(true); setError('');
    void newsApi.adminList(token, page).then(data => { if (current) setResult(data); })
      .catch(err => { if (current) setError(messageOf(err)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [token, refreshKey, page, revision]);
  return <AdminSection title="Publicações">
    <View style={{ flexDirection: 'row' }}>
      <AdminButton icon={FilePlus} primary label="Nova notícia" onPress={() => { setNotice(''); setEditor(null); }} />
    </View>
    {!!notice && <AdminNotice tone="success">{notice}</AdminNotice>}
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
    {loading && <Text style={{ color: colors.muted }}>Carregando publicações…</Text>}
    {!loading && !error && !result?.items.length && <AdminNotice>Crie a primeira notícia do clube.</AdminNotice>}
    {result?.items.map(item => <View key={item.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ width: 54, height: 54, borderRadius: 8, overflow: 'hidden' }}><NewsCover item={item} play={false} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <Text heading style={{ color: colors.text, fontWeight: '700' }}>{item.title}</Text>
        <Text style={{ color: item.publishedAt ? colors.primary : colors.muted, fontSize: 12 }}>{item.publishedAt ? 'Publicada' : 'Rascunho'}</Text>
      </View>
      <AdminButton label={'Editar ' + item.title} icon={Pencil} iconOnly onPress={() => { setNotice(''); setEditor(item); }} />
    </View>)}
    {(page > 1 || result?.hasNext) && <View style={{ flexDirection: 'row', gap: 8 }}>
      <AdminButton label="Anterior" disabled={loading || page <= 1} onPress={() => setPage(value => value - 1)} />
      <AdminButton label="Próxima página" disabled={loading || !result?.hasNext} onPress={() => setPage(value => value + 1)} />
    </View>}
    {editor !== undefined && <NewsEditor original={editor} token={token} onClose={() => setEditor(undefined)}
      onSaved={published => {
        setNotice(published ? 'Notícia publicada no app e no site.' : editor?.publishedAt ? 'Notícia retirada do ar e salva como rascunho.' : 'Rascunho salvo.');
        setEditor(undefined); setPage(1); refresh(value => value + 1);
      }} />}
  </AdminSection>;
}
