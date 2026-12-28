import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { ArrowUpRight, CalendarDays, MapPin, Shield, Ticket } from 'lucide-react-native';
import { clubCrest, clubCrests, type ClubId } from '../config/club';
import type { PatinhoMatchPreview } from '../services/patinho';
import { useTheme } from '../theme/ThemeProvider';
import { matchDate } from '../utils/format';
import { Text } from './Typography';

const testPrefix = /^\[TESTE\]\s*/i;
const crestNames = new Map<string, ClubId>([
  ['esporte', 'esporte'],
  ['esporte de patos', 'esporte'],
  ['esporte clube de patos', 'esporte'],
  ['nacional de patos', 'nacional'],
  ['nacional atletico clube de patos', 'nacional'],
  ['naca de patos', 'nacional'],
]);

function MatchSide({ name, isClub }: { name: string; isClub: boolean }) {
  const { colors } = useTheme();
  const normalized = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
  const crestId = crestNames.get(normalized);
  const crest = isClub ? clubCrest : crestId && clubCrests[crestId];

  return <View style={styles.team}>
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.crest, { backgroundColor: colors.soft, borderColor: colors.border }]}>
      {crest ? <Image accessible={false} source={crest} resizeMode="contain" style={styles.image} />
        : <Shield size={28} color={colors.muted} strokeWidth={1.4} />}
    </View>
    <Text style={[styles.teamName, { color: colors.text }]}>{name}</Text>
  </View>;
}

export function PatinhoMatchCard({ match, onDetails, onCheckout }: {
  match: PatinhoMatchPreview;
  onDetails: () => void;
  onCheckout?: () => void;
}) {
  const { colors } = useTheme();
  const home = match.homeTeam.replace(testPrefix, '');
  const away = match.awayTeam.replace(testPrefix, '');
  const matchup = `${home} × ${away}`;
  const testGame = testPrefix.test(match.homeTeam) || testPrefix.test(match.awayTeam);

  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.brandBorder }]}>
    <View style={styles.cardTop}>
      {(testGame || !!match.competition) && <Text style={[styles.competition, { color: colors.muted }]}>
        {[testGame ? 'Jogo de teste' : '', match.competition].filter(Boolean).join(' · ')}
      </Text>}
      <View style={styles.matchup}>
        <MatchSide name={home} isClub={match.isHome} />
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[styles.versus, { backgroundColor: colors.primarySoft }]}>
          <Text allowFontScaling={false} style={[styles.versusText, { color: colors.primary }]}>×</Text>
        </View>
        <MatchSide name={away} isClub={!match.isHome} />
      </View>
    </View>
    <View style={[styles.details, { borderTopColor: colors.border }]}>
      <View style={styles.detailLine}>
        <CalendarDays size={14} color={colors.primary} />
        <Text style={[styles.detailText, { color: colors.text }]}>{matchDate(match.startsAt)}</Text>
      </View>
      {!!match.stadium && <View style={styles.detailLine}>
        <MapPin size={14} color={colors.muted} />
        <Text style={[styles.detailText, { color: colors.muted }]}>{match.stadium}</Text>
      </View>}
      <Text style={[styles.sale, { color: match.canBuy ? colors.primary : colors.muted }]}>{match.sale}</Text>
    </View>
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Ver jogo: ${matchup}`} onPress={onDetails}
        style={({ pressed }) => [styles.button, { backgroundColor: pressed ? colors.primarySoft : colors.soft }]}>
        <Text style={[styles.buttonLabel, { color: colors.text }]}>Ver jogo</Text>
        <ArrowUpRight size={14} color={colors.primary} />
      </Pressable>
      {onCheckout && <Pressable accessibilityRole="button" accessibilityLabel={`Comprar ingresso: ${matchup}`} onPress={onCheckout}
        style={({ pressed }) => [styles.button, { backgroundColor: pressed ? colors.primaryEnd : colors.primaryStrong }]}>
        <Ticket size={14} color={colors.onPrimary} />
        <Text style={[styles.buttonLabel, { color: colors.onPrimary }]}>Comprar</Text>
      </Pressable>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 9 },
  cardTop: { gap: 9 },
  competition: { textAlign: 'center', fontSize: 11, lineHeight: 15, fontWeight: '700' },
  matchup: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  team: { flex: 1, minWidth: 0, alignItems: 'center', gap: 5 },
  crest: { width: 44, height: 44, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: 33, height: 35 },
  teamName: { alignSelf: 'stretch', textAlign: 'center', fontSize: 13, lineHeight: 18, fontWeight: '700' },
  versus: { marginTop: 9, borderRadius: 13, width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  versusText: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  details: { borderTopWidth: 1, paddingTop: 8, gap: 4 },
  detailLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  detailText: { flex: 1, fontSize: 12, lineHeight: 16 },
  sale: { fontSize: 11, lineHeight: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  button: { flex: 1, minWidth: 82, minHeight: 44, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  buttonLabel: { flexShrink: 1, fontSize: 12, lineHeight: 17, textAlign: 'center', fontWeight: '700' },
});
