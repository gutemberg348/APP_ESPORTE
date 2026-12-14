import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { FilePlus, ImagePlus, Pencil } from 'lucide-react-native';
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

const blank: NewsFields = { title: '', summary: '', body: '', imageUrl: null, videoUrl: null };

function NewsEditor({ original, token, onClose, onSaved }: {
  original: AdminNewsArticle | null;
  token: string;
  onClose: () => void;
  onSaved: (published: boolean) => void;
}) {
  const [form, setForm] = useState<NewsFields>(original || blank);
  const [error, setError] = useState('');
  const [working, setWorking] = useState<'upload' | 'publish' | 'draft' | null>(null);
  const lock = useRef(false);
  const change = <K extends keyof NewsFields,>(key: K, value: NewsFields[K]) => setForm(current => ({ ...current, [key]: value }));

  async function upload() {
    if (lock.current) return;
    lock.current = true; setWorking('upload'); setError('');
    try {
      const file = await pickUploadFile({ types: SHOP_IMAGE_MIME_TYPES, maxBytes: SHOP_IMAGE_MAX_BYTES, tooLarge: 'Selecione uma foto de até 5 MB.', unsupported: 'Selecione uma foto JPG, PNG ou WebP.' });
      if (!file) return;
      const result = await shopAdminApi.uploadImage(token, { mimeType: file.mimeType, base64: file.base64 });
      change('imageUrl', result.url);
    } catch (err) { setError(messageOf(err)); }
    finally { lock.current = false; setWorking(null); }
  }

  async function save(published: boolean) {
    if (lock.current) return;
    const { title, summary, body, imageUrl, videoUrl } = form;
    if (title.trim().length < 3 || summary.trim().length < 5 || body.trim().length < 10) {
      setError('Preencha o título, o resumo e o texto completo.'); return;
    }
    if (published && !imageUrl?.trim() && !videoUrl?.trim()) {
      setError('Adicione uma foto ou um vídeo de capa para publicar.'); return;
    }
    lock.current = true; setWorking(published ? 'publish' : 'draft'); setError('');
    try {
      await newsApi.save(token, { title, summary, body, imageUrl: imageUrl?.trim() || null, videoUrl: videoUrl?.trim() || null, published }, original);
      onSaved(published);
    } catch (err) { setError(messageOf(err)); }
    finally { lock.current = false; setWorking(null); }
  }

  return <Sheet visible centered title={original ? 'Editar notícia' : 'Nova notícia'} onClose={onClose} closeDisabled={!!working}>
    <AdminField label="Título" required value={form.title} onChange={value => change('title', value)} maxLength={100} editable={!working} />
    <AdminField label="Resumo para o feed" required value={form.summary} onChange={value => change('summary', value)}
      maxLength={180} multiline editable={!working} />
    <AdminField label="Texto completo" required value={form.body} onChange={value => change('body', value)} maxLength={15000} multiline editable={!working} />
    <AdminField label="Foto de capa" value={form.imageUrl || ''} onChange={value => change('imageUrl', value)} maxLength={2048}
      autoCapitalize="none" autoCorrect={false} editable={!working} hint="Cole um link HTTPS ou envie uma foto do seu dispositivo." />
    <View style={{ alignItems: 'flex-start' }}>
      <AdminButton icon={ImagePlus} label="Enviar foto" onPress={() => void upload()} loading={working === 'upload'} disabled={!!working} />
    </View>
    <AdminField label="Vídeo de capa (opcional)" value={form.videoUrl || ''} onChange={value => change('videoUrl', value)}
      maxLength={2048} autoCapitalize="none" autoCorrect={false} editable={!working}
      hint="Cole um link HTTPS direto para um MP4. Se adicionar também uma foto, ela aparece enquanto o vídeo carrega." />
    {!!form.imageUrl && <View style={{ height: 142, borderRadius: 13, overflow: 'hidden' }}>
      <NewsCover item={form} play={false} preview={false} />
    </View>}
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
      <AdminButton primary label={original?.publishedAt ? 'Salvar alterações' : 'Publicar notícia'} loading={working === 'publish'}
        disabled={!!working} onPress={() => void save(true)} />
      <AdminButton label={original?.publishedAt ? 'Salvar e retirar do ar' : 'Salvar rascunho'} loading={working === 'draft'}
        disabled={!!working} onPress={() => void save(false)} />
    </View>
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
