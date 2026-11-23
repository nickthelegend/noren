// Noren does not serve US users (Coinbase tokenized stocks are not offered to US persons). Exactly like the web
// RegionGate: the server's /geo refuses a visitor geolocated to the US; everyone else confirms once that they are
// not a US person or resident. The answer is kept on this device.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "../lib/config";

const NOT_US_KEY = "noren.notUS.v1";
export const NOT_US_TEXT = "I am not a US person or resident, and I'm not using Noren from the United States.";

export async function geoCountry(): Promise<string | null> {
  try {
    return (await api.geo()).country ?? null;
  } catch {
    return null; // a local stack has no geo header; the self-attestation still applies
  }
}
export const confirmedNotUS = async () => (await AsyncStorage.getItem(NOT_US_KEY).catch(() => null)) === "1";
export const confirmNotUS = () => AsyncStorage.setItem(NOT_US_KEY, "1");
