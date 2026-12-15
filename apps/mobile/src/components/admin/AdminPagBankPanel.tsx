import React, { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { ExternalLink, KeyRound, RefreshCw, Settings2 } from 'lucide-react-native';
import { useSession } from '../../providers/SessionProvider';
import { pagBankApi, type PagBankSettings } from '../../services/pagbank';
import { useTheme } from '../../theme/ThemeProvider';
import { Sheet } from '../Sheet';
import { Text } from '../Typography';
import { Panel } from '../ui';
import { AdminButton, AdminField, AdminNotice, AdminSection } from './AdminControls';
import { AdminBadge } from './AdminLayout';
import { useShopAction } from './shop/useShopAction';

export function AdminPagBankPanel({ token, refreshKey }: { token: string; refreshKey: number }) {
  const { member } = useSession();
  const { colors } = useTheme();
  const { busy, error, run, setError } = useShopAction();
  const [status, setStatus] = useState<PagBankSettings>();
  const [edit, setEdit] = useState(false);
  const [revealed, setRevealed] = useState<{ clientId: string; clientSecret: string }>();
  const [notice, setNotice] = useState('');
  const refresh = () => run(async () => setStatus(await pagBankApi.status(token)));

  useEffect(() => {
    let current = true;
    void pagBankApi.status(token).then(result => { if (current) { setStatus(result); setError(''); } })
      .catch(err => { if (current) setError(err instanceof Error ? err.message : 'Não foi possível consultar o PagBank.'); });
    return () => { current = false; };
  }, [token, refreshKey, setError]);

  return <Panel><AdminSection title="PagBank" description="Conta do clube para receber Pix de ingressos, loja, associação e bilheteria.">
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
    {!!notice && <AdminNotice tone="success">{notice}</AdminNotice>}
    {status && <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 }}>
        <AdminBadge label={status.environment === 'sandbox' ? 'Sandbox' : 'Produção'} />
        <AdminBadge label={status.method ? status.method === 'connect' ? 'Conta conectada' : 'Token do clube cadastrado' : 'Conta pendente'} tone={status.method ? 'success' : 'warning'} />
        <AdminBadge label={status.enabled ? 'PagBank selecionado na VPS' : 'PagBank em preparação'} />
      </View>
      {!!status.sellerId && <Text selectable style={{ color: colors.muted, fontSize: 12 }}>Conta PagBank · {status.sellerId}</Text>}
      {!status.storageReady && <AdminNotice>Configure a chave de criptografia PagBank na VPS para cadastrar a conta.</AdminNotice>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <AdminButton label="Configurar credenciais" icon={Settings2} primary disabled={busy || !status.storageReady} onPress={() => { setNotice(''); setEdit(true); }} />
        {status.clientId && status.hasClientSecret && status.hasApplicationToken && <AdminButton label="Autorizar no PagBank" icon={ExternalLink} disabled={busy}
          onPress={() => void run(async () => {
            const { authorizationUrl } = await pagBankApi.start(token);
            if (Platform.OS === 'web') window.location.assign(authorizationUrl);
            else await Linking.openURL(authorizationUrl);
          })} />}
        {member?.role === 'OWNER' && status.hasClientSecret && <AdminButton label="Ver Client Secret" icon={KeyRound} disabled={busy}
          onPress={() => void run(async () => setRevealed(await pagBankApi.reveal(token)))} />}
        <AdminButton label="Atualizar status" icon={RefreshCw} disabled={busy} onPress={() => void refresh()} />
      </View>
    </>}
    {!status && !error && <Text style={{ color: colors.muted }}>Consultando integração…</Text>}
    {edit && status && <PagBankCredentials token={token} status={status} onClose={() => setEdit(false)} onSaved={value => {
      setStatus(value); setEdit(false); setNotice('Credenciais do PagBank salvas.');
    }} />}
    {revealed && <Sheet visible title="Credenciais do PagBank" onClose={() => setRevealed(undefined)}>
      <Text style={{ color: colors.muted }}>Client ID</Text>
      <Text selectable style={{ color: colors.text }}>{revealed.clientId}</Text>
      <Text style={{ color: colors.muted }}>Client Secret</Text>
      <Text selectable style={{ color: colors.text }}>{revealed.clientSecret}</Text>
      <AdminButton label="Ocultar credenciais" onPress={() => setRevealed(undefined)} />
    </Sheet>}
  </AdminSection></Panel>;
}

function PagBankCredentials({ token, status, onClose, onSaved }: { token: string; status: PagBankSettings; onClose: () => void; onSaved: (status: PagBankSettings) => void }) {
  const { colors } = useTheme();
  const { busy, error, run } = useShopAction();
  const [clientId, setClientId] = useState(status.clientId);
  const [clientSecret, setClientSecret] = useState('');
  const [applicationToken, setApplicationToken] = useState('');
  const [sellerToken, setSellerToken] = useState('');
  return <Sheet visible editor title="Conta PagBank do clube" onClose={onClose} closeDisabled={busy} footer={<>
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
    <AdminButton label="Salvar credenciais" primary loading={busy} onPress={() => void run(async () => {
      onSaved(await pagBankApi.save(token, { clientId: clientId.trim(), version: status.version,
        ...(clientSecret.trim() && { clientSecret: clientSecret.trim() }), ...(applicationToken.trim() && { applicationToken: applicationToken.trim() }),
        ...(sellerToken.trim() && { sellerToken: sellerToken.trim() }),
      }));
    })} />
  </>}>
    <AdminSection title="Token da conta" description="Use o token de integração da conta PagBank que deve receber as vendas do clube.">
      <AdminField label="Token do clube" value={sellerToken} onChange={setSellerToken} secureTextEntry autoCorrect={false} autoCapitalize="none"
        editable={!busy} maxLength={4096} placeholder={status.method === 'token' ? 'Já cadastrado. Digite para trocar.' : 'Cole o token da conta'} />
    </AdminSection>
    <AdminSection title="PagBank Connect" description="Preencha os dados da aplicação para autorizar a conta do clube pelo PagBank.">
      <AdminField label="Client ID" value={clientId} onChange={setClientId} autoCorrect={false} autoCapitalize="none" editable={!busy} maxLength={36} />
      <AdminField label="Client Secret" value={clientSecret} onChange={setClientSecret} secureTextEntry autoCorrect={false} autoCapitalize="none"
        editable={!busy} maxLength={4096} placeholder={status.hasClientSecret ? 'Já cadastrado. Digite para trocar.' : 'Cole o Client Secret'} />
      <AdminField label="Token da aplicação" value={applicationToken} onChange={setApplicationToken} secureTextEntry autoCorrect={false} autoCapitalize="none"
        editable={!busy} maxLength={4096} placeholder={status.hasApplicationToken ? 'Já cadastrado. Digite para trocar.' : 'Cole o token da aplicação'} />
      <Text style={{ color: colors.muted, fontSize: 12 }}>URL de redirecionamento do Connect</Text>
      <Text selectable style={{ color: colors.text, fontSize: 12 }}>{status.redirectUri}</Text>
    </AdminSection>
  </Sheet>;
}
