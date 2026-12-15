import React, { useState } from 'react';
import { Modal, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, QrCode } from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import { useTheme } from '../theme/ThemeProvider';
import { AdminButton } from './admin/AdminControls';
import { AdminModalBackdrop, useAdminModalBackdrop } from './admin/AdminModalBackdrop';
import { TicketBarcode } from './TicketBarcode';
import { Text } from './Typography';
import { TextAction } from './ui';

export type TicketFormat = 'qr' | 'bars';
type Display = { format: TicketFormat; width: number; height: number };

export function TicketSymbol({ format, width, height, qr, code }: Display & { qr: string; code?: string | null }) {
  if (format === 'bars' && code) return <TicketBarcode code={code} width={width} height={Math.min(180, Math.max(48, height - 50))} />;
  const side = Math.floor(Math.min(width, height, 620));
  const margin = Math.ceil(side * 0.085);
  return side > 2 * margin && <View accessible accessibilityLabel="QR Code do ingresso" style={{ padding: margin, alignSelf: 'center', backgroundColor: '#fff' }}>
    <QRCode value={qr} size={side - margin * 2} color="#000" backgroundColor="#fff" />
  </View>;
}

export function TicketPresentation({ children, hasBarcode = true }: { children: (display: Display) => React.ReactNode; hasBarcode?: boolean }) {
  const { colors } = useTheme();
  const admin = useAdminModalBackdrop();
  const [visible, setVisible] = useState(false);
  const [format, setFormat] = useState<TicketFormat>('qr');
  const [area, setArea] = useState({ width: 0, height: 0 });
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const close = () => setVisible(false);
  return <>
    <AdminButton label="Apresentar ingresso" primary icon={QrCode} onPress={() => {
      setArea({ width: 0, height: 0 });
      setFormat('qr');
      setVisible(true);
    }} />
    {visible && <Modal visible transparent={admin} hardwareAccelerated={admin} presentationStyle={admin ? 'overFullScreen' : 'fullScreen'}
      animationType={admin ? 'none' : 'fade'} onRequestClose={close} supportedOrientations={['portrait', 'landscape']}>
      <View style={{ flex: 1, ...(admin && {
        alignItems: 'center', justifyContent: 'center', paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12),
        paddingLeft: Math.max(insets.left, 12), paddingRight: Math.max(insets.right, 12),
      }) }}>
        {admin && <AdminModalBackdrop onDismiss={close} />}
        <View accessibilityViewIsModal role={admin ? 'dialog' : undefined} aria-modal={admin || undefined}
          accessibilityLabel={admin ? 'Ingresso de entrada' : undefined} style={admin
            ? { width: '100%', maxWidth: 760, height: '94%', padding: 12, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 20 }
            : { flex: 1, backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
            <TextAction label="Voltar" icon={ChevronLeft} onPress={close} />
            <Text heading accessibilityRole="header" style={{ flex: 1, color: colors.text, fontSize: 20 }}>Ingresso de entrada</Text>
          </View>
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 }}
            onLayout={({ nativeEvent: { layout } }) => setArea({ width: Math.floor(layout.width), height: Math.floor(layout.height) })}>
            {children({ format, ...area })}
          </View>
          {hasBarcode && <View style={{ alignSelf: 'center', paddingVertical: height < 450 ? 2 : 10 }}>
            <AdminButton label={format === 'qr' ? 'Usar código de barras' : 'Usar QR Code'} onPress={() => setFormat(format === 'qr' ? 'bars' : 'qr')} />
          </View>}
        </View>
      </View>
    </Modal>}
  </>;
}

export function PrintedTicketPresentation({ qr, code }: { qr: string; code?: string | null }) {
  return <TicketPresentation hasBarcode={Boolean(code)}>{display => display.width > 0 && display.height > 0 && <TicketSymbol {...display} qr={qr} code={code} />}</TicketPresentation>;
}
