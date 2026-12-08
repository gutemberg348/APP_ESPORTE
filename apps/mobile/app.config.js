const brands = require('../../packages/shared/brands.json');

module.exports = ({ config }) => {
  const id = process.env.EXPO_PUBLIC_CLUB || 'esporte';
  const club = brands[id];
  if (!club) throw new Error(`Clube não configurado: ${id}`);
  return {
    ...config,
    // EAS and Expo prebuild must derive the same Xcode target from this name.
    name: process.env.IOS_XCODE_PROJECT_NAME || club.appName,
    version: process.env.IOS_RELEASE_VERSION || config.version,
    icon: `./assets/launcher/${id}.png`,
    ios: {
      ...config.ios,
      infoPlist: {
        ...config.ios?.infoPlist,
        CFBundleDisplayName: club.appName,
      },
    },
    android: {
      ...config.android,
      adaptiveIcon: {
        foregroundImage: `./assets/launcher/${id}-foreground.png`,
        backgroundColor: '#ffffff',
      },
    },
    // Preserve bundle/package IDs and deep-link schemes for existing installs.
    plugins: config.plugins.map((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-camera'
      ? [plugin[0], { ...plugin[1], cameraPermission: `Permitir que o app do ${club.name} leia QRs de ingressos e vendas.` }]
      : plugin),
    extra: { ...config.extra, clubId: id },
  };
};
