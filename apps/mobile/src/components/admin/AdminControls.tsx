import React, { useRef, useState } from 'react';
import { View, Pressable, Modal, ScrollView, ActivityIndicator, Switch, Platform, StyleSheet, useWindowDimensions, type TextInputProps } from 'react-native';
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Moon, Search, SlidersHorizontal, MoreHorizontal, Sun, X, type LucideIcon } from 'lucide-react-native';
import { Text, TextInput } from '../Typography';
import { useTheme } from '../../theme/ThemeProvider';
import { AdminModalBackdrop, useAdminModalBackdrop } from './AdminModalBackdrop';
import { calendarMonth, calendarToday, calendarValue, displayCalendarValue, readCalendarValue, shiftCalendarMonth, type CalendarDate } from '../../utils/admin-calendar';
import type { InputMask } from '@nacional/shared/forms';

export interface AdminButtonProps {
  label: string; onPress: () => void; disabled?: boolean; loading?: boolean; primary?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline'; size?: 'normal' | 'small' | 'large'; icon?: LucideIcon; iconOnly?: boolean; fullWidth?: boolean;
}
export function AdminButton({ label, onPress, disabled = false, loading = false, primary = false, variant, icon: Icon, iconOnly = false, fullWidth = false, size = 'normal' }: AdminButtonProps) {
  const { colors } = useTheme();
  const [hover, setHover] = useState(false), [focus, setFocus] = useState(false);
  const mode = variant || (primary ? 'primary' : 'secondary'), filled = mode === 'primary' || mode === 'danger';
  const outlineDanger = mode === 'danger-outline';
  const ink = mode === 'primary' ? colors.onPrimary : mode === 'danger' ? '#ffffff' : outlineDanger ? colors.danger : colors.text;
  const border = outlineDanger ? colors.danger : colors.border;
  const inactive = disabled || loading;
  return <Pressable hitSlop={size === 'small' ? 6 : undefined} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: inactive, busy: loading }} disabled={inactive} onPress={onPress} onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} style={({ pressed }) => ({ minHeight: size === 'large' ? 50 : size === 'small' ? 32 : 40, minWidth: size === 'small' ? 32 : 40, alignSelf: fullWidth ? 'stretch' : undefined, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, paddingHorizontal: iconOnly ? 9 : size === 'small' ? 10 : 14, paddingVertical: size === 'small' ? 4 : 9, borderRadius: 8, borderWidth: 1, borderColor: focus ? colors.primary : mode === 'ghost' || filled ? 'transparent' : border, backgroundColor: mode === 'primary' ? colors.primaryStrong : mode === 'danger' ? '#b42338' : hover || pressed ? colors.soft : mode === 'ghost' ? 'transparent' : colors.surface, opacity: inactive ? 0.45 : pressed ? 0.8 : 1, ...(Platform.OS === 'web' ? { outlineStyle: 'none', boxShadow: focus ? `0 0 0 3px ${colors.primary}20` : 'none', transitionDuration: '140ms' } as object : {}) })}>
    {loading ? <ActivityIndicator size="small" color={ink} /> : Icon ? <Icon size={16} color={filled || outlineDanger ? ink : colors.muted} strokeWidth={1.8} /> : null}
    {!iconOnly && <Text style={{ color: ink, fontSize: size === 'large' ? 15 : 13, lineHeight: 20, fontWeight: '600', flexShrink: 1, textAlign: 'center' }}>{label}</Text>}
  </Pressable>;
}

export function ThemeButton({ iconOnly = true }: { iconOnly?: boolean }) {
  const { isDark, toggle } = useTheme();
  return <AdminButton
    label={isDark ? 'Usar tema claro' : 'Usar tema escuro'}
    icon={isDark ? Sun : Moon}
    iconOnly={iconOnly}
    onPress={toggle}
  />;
}

const AdminGridContext = React.createContext(false);
interface FieldShellProps extends React.PropsWithChildren {
  label: string; hint?: string; error?: string; required?: boolean; grow?: boolean;
}
function FieldShell({ label, hint, error, required, grow, children }: FieldShellProps) {
  const inGrid = React.useContext(AdminGridContext);
  const { colors } = useTheme();
  return <View style={[{ gap: 7, minWidth: 0 }, !inGrid && grow && { flexGrow: 1, flexBasis: 200 }]}><Text style={{ color: colors.text, fontSize: 12, lineHeight: 18, fontWeight: '500' }}>{label}{required && <Text style={{ color: colors.primary }}> *</Text>}</Text>{children}{(error || hint) && <Text accessibilityRole={error ? 'alert' : undefined} style={{ color: error ? colors.danger : colors.subtle, fontSize: 11, lineHeight: 17 }}>{error || hint}</Text>}</View>;
}
export interface AdminFieldProps extends Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText' | 'style'> {
  label: string; value: string; onChange: (value: string) => void; numeric?: boolean; hint?: string; error?: string; required?: boolean; grow?: boolean; icon?: LucideIcon; prefix?: string; mask?: InputMask;
}
export function AdminField({ label, value, onChange, numeric = false, hint, error, required, grow, icon: Icon, prefix, mask, secureTextEntry, editable = true, multiline, onFocus, onBlur, ...inputProps }: AdminFieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false), [visible, setVisible] = useState(false);
  return <FieldShell {...{ label, hint, error, required, grow }}><View style={{ flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', gap: 9, borderWidth: 1, borderColor: error ? colors.danger : focused ? colors.primary : colors.border, backgroundColor: editable ? colors.surface : colors.soft, borderRadius: 8, paddingHorizontal: 12, opacity: editable ? 1 : 0.65, ...(Platform.OS === 'web' ? { boxShadow: focused ? `0 0 0 3px ${colors.primary}12` : 'none', transitionDuration: '140ms' } : {}) }}>
    {Icon && <Icon size={16} color={focused ? colors.primary : colors.subtle} style={{ marginTop: multiline ? 13 : 0 }} />}{prefix && <Text style={{ color: colors.subtle, fontSize: 13 }}>{prefix}</Text>}
    <TextInput {...inputProps} mask={mask || (prefix === 'R$' ? 'money' : inputProps.keyboardType === 'number-pad' ? 'integer' : undefined)} accessibilityLabel={label} accessibilityState={{ disabled: !editable }} value={value} onChangeText={onChange} editable={editable} multiline={multiline} keyboardType={numeric || mask === 'money' || prefix === 'R$' ? 'decimal-pad' : inputProps.keyboardType} secureTextEntry={secureTextEntry && !visible} onFocus={(event) => { setFocused(true); onFocus?.(event); }} onBlur={(event) => { setFocused(false); onBlur?.(event); }} placeholderTextColor={colors.subtle} style={{ flex: 1, minWidth: 0, minHeight: multiline ? 88 : 43, paddingVertical: 11, color: colors.text, fontSize: 13, lineHeight: 20, textAlignVertical: multiline ? 'top' : 'center', ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as object : {}) }} />
    {secureTextEntry && <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Ocultar senha' : 'Mostrar senha'} disabled={!editable} onPress={() => setVisible((value) => !value)} style={{ alignItems: 'center', justifyContent: 'center', minWidth: 36, minHeight: 42 }}>{visible ? <EyeOff size={17} color={colors.muted} /> : <Eye size={17} color={colors.muted} />}</Pressable>}
  </View></FieldShell>;
}
type Anchor = { x: number; y: number; width: number; height: number };
function ControlPopover({ title, anchor, onClose, children, width = 360, height = 540 }: React.PropsWithChildren<{ title: string; anchor: Anchor | null; onClose: () => void; width?: number; height?: number }>) {
  const { colors } = useTheme(), viewport = useWindowDimensions();
  const adminBackdrop = useAdminModalBackdrop();
  const desktop = Platform.OS === 'web' && viewport.width >= 768;
  const popoverWidth = Math.min(viewport.width - 32, Math.max(width, anchor?.width || 0));
  const maxHeight = Math.max(160, Math.min(height, viewport.height - 64));
  const left = Math.max(16, Math.min(anchor?.x || 16, viewport.width - popoverWidth - 16));
  const below = (anchor?.y || 0) + (anchor?.height || 0) + 8;
  const above = (anchor?.y || 0) - maxHeight - 8;
  const top = below + maxHeight <= viewport.height - 16 ? below : above >= 16 ? above : Math.max(16, viewport.height - maxHeight - 16);
  return <Modal transparent hardwareAccelerated={adminBackdrop} animationType={adminBackdrop ? 'none' : 'fade'} presentationStyle="overFullScreen" visible onRequestClose={onClose}><View style={{ flex: 1, justifyContent: desktop ? undefined : 'center', alignItems: desktop ? undefined : 'center', padding: desktop ? 0 : 16 }}>{adminBackdrop ? <AdminModalBackdrop light onDismiss={onClose} />
    : <Pressable accessibilityLabel="Fechar seleção" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: desktop ? 'transparent' : '#00000050' }]} />}<View accessibilityViewIsModal style={{ width: popoverWidth, maxHeight, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...(desktop ? { position: 'absolute', top, left } : {}), ...(Platform.OS === 'web' ? { boxShadow: '0 12px 48px #00000020' } : {}) }}><View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 5, paddingBottom: 9, gap: 10 }}><Text style={{ color: colors.text, fontSize: 13, fontWeight: '600', flex: 1 }}>{title}</Text><AdminButton label="Fechar seleção" icon={X} iconOnly variant="ghost" onPress={onClose} /></View>{children}</View></View></Modal>;
}
export interface AdminOption { value: string; label: string; description?: string; disabled?: boolean }
interface SelectProps { label: string; value: string; options: AdminOption[]; onChange: (value: string) => void; placeholder?: string; hint?: string; error?: string; disabled?: boolean; required?: boolean; grow?: boolean; searchable?: boolean }
export function AdminSelect({ label, value, options, onChange, placeholder = 'Selecionar', hint, error, disabled = false, required, grow, searchable = true }: SelectProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false), [search, setSearch] = useState(''), [anchor, setAnchor] = useState<Anchor | null>(null), [focus, setFocus] = useState(false);
  const trigger = useRef<React.ComponentRef<typeof View>>(null);
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const selected = options.find((option) => option.value === value), filtered = options.filter((option) => normalize(`${option.label} ${option.description || ''}`).includes(normalize(search)));
  function show() { if (disabled) return; setSearch(''); trigger.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height })); setOpen(true); }
  function close() { setOpen(false); }
  return <FieldShell {...{ label, hint, error, required, grow }}><Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={`${label}: ${selected?.label || placeholder}`} accessibilityState={{ disabled, expanded: open }} disabled={disabled} onPress={show} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} style={{ minHeight: 45, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: error ? colors.danger : focus || open ? colors.primary : colors.border, backgroundColor: disabled ? colors.soft : colors.surface, opacity: disabled ? 0.55 : 1 }}><Text numberOfLines={1} style={{ flex: 1, color: selected ? colors.text : colors.subtle, fontSize: 13, lineHeight: 20 }}>{selected?.label || placeholder}</Text><ChevronDown size={15} color={colors.subtle} /></Pressable>{open && <ControlPopover title={label} anchor={anchor} height={Math.min(500, 85 + (searchable && options.length > 5 ? 85 : 0) + Math.min(filtered.length, 7) * 50)} onClose={close}>
    {searchable && options.length > 5 && <View style={{ marginBottom: 8 }}><AdminField label="Buscar opção" value={search} onChange={setSearch} icon={Search} placeholder="Digite para buscar…" autoFocus autoCapitalize="none" /></View>}
    <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={{ maxHeight: 310 }} contentContainerStyle={{ gap: 2 }}>{filtered.map((option) => <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked: option.value === value, disabled: option.disabled }} disabled={option.disabled} onPress={() => { onChange(option.value); close(); }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, minHeight: 43, borderRadius: 6, backgroundColor: value === option.value ? colors.primarySoft : pressed ? colors.soft : 'transparent', opacity: option.disabled ? 0.4 : 1 })}><View style={{ flex: 1, gap: 3 }}><Text style={{ fontSize: 13, color: value === option.value ? colors.primary : colors.text }}>{option.label}</Text>{option.description && <Text style={{ fontSize: 11, color: colors.subtle }}>{option.description}</Text>}</View>{option.value === value && <Check size={16} color={colors.primary} />}</Pressable>)}{!filtered.length && <Text style={{ color: colors.muted, padding: 18, fontSize: 13 }}>Nenhuma opção encontrada.</Text>}</ScrollView>
  </ControlPopover>}</FieldShell>;
}
const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export function AdminDateTimeField({ label, value, onChange, optional = false, disabled = false, grow = false, hint, required = !optional, defaultTime = '16:00' }: { label: string; value: string; onChange: (value: string) => void; optional?: boolean; disabled?: boolean; grow?: boolean; hint?: string; required?: boolean; defaultTime?: string }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false), [anchor, setAnchor] = useState<Anchor | null>(null);
  const [date, setDate] = useState<CalendarDate>(calendarToday), [month, setMonth] = useState(() => ({ year: calendarToday().year, month: calendarToday().month }));
  const [hour, setHour] = useState('16'), [minute, setMinute] = useState('00');
  const trigger = useRef<React.ComponentRef<typeof View>>(null), today = calendarToday();
  function show() { const parsed = readCalendarValue(value), selected = parsed || today; setDate(selected); setMonth({ year: selected.year, month: selected.month }); setHour(parsed?.hour || defaultTime.slice(0, 2)); setMinute(parsed?.minute || defaultTime.slice(3, 5)); trigger.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height })); setOpen(true); }
  function move(delta: number) { setMonth(shiftCalendarMonth(month.year, month.month, delta)); }
  const years = Array.from({ length: Math.max(today.year + 20, month.year) - Math.min(today.year - 10, month.year) + 1 }, (_, index) => Math.min(today.year - 10, month.year) + index);
  return <FieldShell label={label} hint={hint} required={required} grow={grow}><Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={`${label}: ${value ? displayCalendarValue(value) : 'Selecionar data e hora'}`} accessibilityState={{ disabled, expanded: open }} disabled={disabled} onPress={show} style={{ minHeight: 45, flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderColor: open ? colors.primary : colors.border, borderRadius: 8, backgroundColor: disabled ? colors.soft : colors.surface, paddingHorizontal: 12, paddingVertical: 10, opacity: disabled ? 0.55 : 1 }}><CalendarDays size={16} color={colors.subtle} /><Text style={{ color: value ? colors.text : colors.subtle, fontSize: 13, lineHeight: 20, flex: 1 }}>{value ? displayCalendarValue(value) : 'Selecionar data e hora'}</Text><ChevronDown size={14} color={colors.subtle} /></Pressable>{open && <ControlPopover title={label} anchor={anchor} width={356} onClose={() => setOpen(false)}><ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerStyle={{ gap: 12 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><AdminButton label="Mês anterior" icon={ChevronLeft} iconOnly variant="ghost" onPress={() => move(-1)} /><View style={{ flex: 1 }}><AdminSelect label="Mês" value={String(month.month)} options={months.map((label, index) => ({ value: String(index), label }))} onChange={(value) => setMonth({ ...month, month: Number(value) })} /></View><View style={{ width: 98 }}><AdminSelect label="Ano" value={String(month.year)} options={years.map((year) => ({ value: String(year), label: String(year) }))} onChange={(value) => setMonth({ ...month, year: Number(value) })} /></View><AdminButton label="Próximo mês" icon={ChevronRight} iconOnly variant="ghost" onPress={() => move(1)} /></View>
    <View style={{ flexDirection: 'row' }}>{['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((day, index) => <Text key={index} style={{ width: `${100 / 7}%`, color: colors.subtle, fontSize: 11, textAlign: 'center', paddingVertical: 6 }}>{day}</Text>)}</View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{calendarMonth(month.year, month.month).map((day) => { const selected = day.year === date.year && day.month === date.month && day.day === date.day, isToday = day.year === today.year && day.month === today.month && day.day === today.day; return <View key={`${day.year}-${day.month}-${day.day}`} style={{ width: `${100 / 7}%`, padding: 2 }}><Pressable accessibilityRole="button" accessibilityLabel={`${day.day} de ${months[day.month]} de ${day.year}`} accessibilityState={{ selected }} onPress={() => { setDate(day); if (day.month !== month.month) setMonth({ year: day.year, month: day.month }); }} style={({ pressed }) => ({ height: 34, borderRadius: 7, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: isToday ? colors.brandBorder : 'transparent', backgroundColor: selected ? colors.primaryStrong : pressed ? colors.soft : 'transparent' })}><Text style={{ color: selected ? colors.onPrimary : day.month === month.month ? colors.text : colors.subtle, opacity: day.month === month.month || selected ? 1 : 0.5, fontSize: 12, fontWeight: selected ? '600' : '400' }}>{day.day}</Text></Pressable></View>; })}</View>
    <View style={{ flexDirection: 'row', gap: 10, paddingTop: 10, borderTopWidth: 1, borderColor: colors.border }}><View style={{ flex: 1 }}><AdminSelect label="Hora" value={hour} options={Array.from({ length: 24 }, (_, index) => ({ value: String(index).padStart(2, '0'), label: String(index).padStart(2, '0') }))} onChange={setHour} /></View><View style={{ flex: 1 }}><AdminSelect label="Minuto" value={minute} options={Array.from({ length: 60 }, (_, index) => ({ value: String(index).padStart(2, '0'), label: String(index).padStart(2, '0') }))} onChange={setMinute} /></View></View><Text style={{ color: colors.subtle, fontSize: 11 }}>Horário de Patos · UTC−3</Text>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingTop: 4 }}><AdminButton label={optional ? 'Limpar' : 'Hoje'} variant="ghost" onPress={() => { if (optional) { onChange(''); setOpen(false); } else { setDate(today); setMonth({ year: today.year, month: today.month }); } }} /><AdminButton primary label="Aplicar data" onPress={() => { onChange(calendarValue(date, hour, minute)); setOpen(false); }} /></View>
  </ScrollView></ControlPopover>}</FieldShell>;
}
export function AdminToggle({ label, value, onChange, hint, disabled = false, checkbox = false }: { label: string; value: boolean; onChange: (value: boolean) => void; hint?: string; disabled?: boolean; checkbox?: boolean }) {
  const { colors } = useTheme();
  const content = <View style={{ flex: 1, gap: 3 }}><Text style={{ color: colors.text, fontSize: 13, lineHeight: 20 }}>{label}</Text>{hint && <Text style={{ color: colors.subtle, fontSize: 11, lineHeight: 18 }}>{hint}</Text>}</View>;
  return checkbox ? <Pressable disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: value, disabled }} onPress={() => onChange(!value)} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 42, paddingVertical: 9, opacity: disabled ? 0.5 : 1 }}><View style={{ width: 19, height: 19, borderWidth: 1, borderColor: value ? colors.primaryStrong : colors.border, backgroundColor: value ? colors.primaryStrong : colors.surface, borderRadius: 5, alignItems: 'center', justifyContent: 'center' }}>{value && <Check size={13} color={colors.onPrimary} strokeWidth={2.5} />}</View>{content}</Pressable> : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 48, paddingVertical: 6, opacity: disabled ? 0.5 : 1 }}>{content}<Switch accessibilityLabel={label} disabled={disabled} value={value} onValueChange={onChange} trackColor={{ false: colors.border, true: colors.primaryStrong }} thumbColor="#ffffff" /></View>;
}
export function AdminFormGrid({ children }: React.PropsWithChildren) {
  const [width, setWidth] = useState(0);
  return <AdminGridContext.Provider value={true}><View onLayout={({ nativeEvent }) => setWidth(Math.round(nativeEvent.layout.width))} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12 }}>{React.Children.toArray(children).map((child, index) => <View key={index} style={{ flexGrow: 1, flexShrink: 1, flexBasis: width < 520 ? '100%' : 240, maxWidth: '100%', minWidth: 0 }}>{child}</View>)}</View></AdminGridContext.Provider>;
}
export function AdminSection({ title, description, children }: React.PropsWithChildren<{ title: string; description?: string }>) {
  const { colors } = useTheme();
  return <View style={{ gap: 16 }}><View style={{ gap: 4, paddingBottom: 12, borderBottomWidth: 1, borderColor: colors.border }}><Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>{title}</Text>{description && <Text style={{ color: colors.subtle, fontSize: 12, lineHeight: 19 }}>{description}</Text>}</View>{children}</View>;
}
export function AdminNotice({ children, tone = 'neutral' }: React.PropsWithChildren<{ tone?: 'neutral' | 'error' | 'success' | 'warning' }>) {
  const { colors } = useTheme();
  const color = { neutral: colors.muted, error: colors.danger, success: colors.primary, warning: colors.gold }[tone];
  return <View style={{ padding: 12, borderRadius: 8, backgroundColor: tone === 'neutral' ? colors.soft : `${color}0b`, borderWidth: 1, borderColor: tone === 'neutral' ? colors.border : `${color}22` }}><Text accessibilityRole={tone === 'error' ? 'alert' : undefined} style={{ color, fontSize: 12, lineHeight: 20 }}>{children}</Text></View>;
}
export function AdminMenu({ items, disabled = false }: { items: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }[]; disabled?: boolean }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false), [anchor, setAnchor] = useState<Anchor | null>(null);
  const trigger = useRef<React.ComponentRef<typeof View>>(null);
  return <View ref={trigger} style={{ alignSelf: 'flex-start' }}><AdminButton label="Ações" icon={MoreHorizontal} disabled={disabled} onPress={() => { trigger.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height })); setOpen(true); }} />{open && <ControlPopover title="Ações disponíveis" width={250} height={80 + items.length * 44} anchor={anchor} onClose={() => setOpen(false)}><ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>{items.map((item) => <Pressable key={item.label} disabled={item.disabled} accessibilityRole="button" accessibilityState={{ disabled: item.disabled }} onPress={() => { setOpen(false); item.onPress(); }} style={({ pressed }) => ({ minHeight: 42, padding: 11, borderRadius: 6, backgroundColor: pressed ? colors.soft : 'transparent', opacity: item.disabled ? 0.4 : 1 })}><Text style={{ color: item.danger ? colors.danger : colors.text, fontSize: 13 }}>{item.label}</Text></Pressable>)}</ScrollView></ControlPopover>}</View>;
}
export function AdminFilterPanel({ children, title = 'Filtros', leading }: React.PropsWithChildren<{ title?: string; leading?: React.ReactNode }>) {
  const { colors } = useTheme(), { width } = useWindowDimensions();
  const [expanded, setExpanded] = useState(width >= 1024);
  return <View style={{ borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 10, padding: 16, gap: expanded || leading ? 16 : 0 }}>{leading}<Pressable accessibilityRole="button" accessibilityLabel={expanded ? 'Recolher filtros' : 'Mostrar filtros'} accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 28 }}><SlidersHorizontal size={15} color={colors.muted} /><Text style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: '500' }}>{title}</Text><Text style={{ color: colors.subtle, fontSize: 11 }}>{expanded ? 'Recolher' : 'Mostrar'}</Text><ChevronDown size={14} color={colors.subtle} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} /></Pressable>{expanded && <View style={{ gap: 14 }}>{children}</View>}</View>;
}
