import React from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { ThemeProvider } from './src/theme/ThemeProvider';
import { SessionProvider } from './src/providers/SessionProvider';
import { AppNavigator } from './src/navigation/AppNavigator';
import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { FontDisplay, useFonts } from 'expo-font';
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
const fontAssets = { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold, Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold };
const appFonts = Platform.OS === 'web'
  ? Object.fromEntries(Object.entries(fontAssets).map(([name, uri]) => [name, { uri, display: FontDisplay.SWAP }]))
  : fontAssets;
export default function App() {
  const [loaded, error] = useFonts(appFonts);
  const fontsReady = Platform.OS === 'web' || loaded || !!error;
  return <SafeAreaProvider><KeyboardProvider preload={false}><ThemeProvider><SessionProvider><AppNavigator fontsReady={fontsReady} /></SessionProvider></ThemeProvider></KeyboardProvider></SafeAreaProvider>;
}
