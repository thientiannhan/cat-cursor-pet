import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { PetOverlay } from "./pet/PetOverlay";
import { StudioApp } from "./studio/StudioApp";

function resolveMode(): "studio" | "overlay" {
  const q = new URLSearchParams(window.location.search).get("window");
  if (q === "overlay") return "overlay";
  if (q === "studio") return "studio";
  try {
    if (getCurrentWebviewWindow().label === "pet-overlay") return "overlay";
  } catch {
    // browser preview fallback
  }
  return "studio";
}

export default function App() {
  return resolveMode() === "overlay" ? <PetOverlay /> : <StudioApp />;
}
