// Expo's preset, with the worklets plugin (react-native-reanimated 4) added explicitly and last, as Reanimated
// requires; the preset's own auto-add is switched off so it isn't applied twice.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [["babel-preset-expo", { worklets: false, reanimated: false }]],
    plugins: ["react-native-worklets/plugin"],
  };
};
