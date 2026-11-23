// Metro: Expo's defaults. viem's package exports need the "exports" field resolution, which Expo enables by default.
const { getDefaultConfig } = require("expo/metro-config");

module.exports = getDefaultConfig(__dirname);
