export type PetColor =
  // Cats
  | "black"
  | "orange"
  | "white"
  | "calico"
  | "ragdoll"
  | "mochi"
  | "galaxy"
  | "shorthair"
  | "tuxedo"
  | "gray"
  | "cream"
  // Dogs
  | "samoyed"
  | "shiba"
  | "corgi"
  | "shiba_black"
  | "golden"
  | "puppy3d"
  // Wild
  | "kitsune"
  | "panda"
  | "capybara"
  | "otter"
  // Custom
  | "custom_dog";

export type CatColor = PetColor;
export type PetMode = "follow" | "roam" | "sleep";

export interface PetSettings {
  petColor: PetColor;
  petMode: PetMode;
  petScale: number;
  petEnabled: boolean;
  dogRenderMode: "3d" | "2d";
  shading: boolean;
}

export interface CursorPayload {
  x: number;
  y: number;
  screenW: number;
  screenH: number;
  left?: boolean;
  right?: boolean;
  middle?: boolean;
  busy?: boolean;
  leftClicks?: number;
  rightClicks?: number;
  middleClicks?: number;
  scroll?: number;
  inUi?: boolean;
}

export type PetCategory = "cats" | "dogs" | "wild" | "custom";

export interface PetMeta {
  key: PetColor;
  name: string;
  subtitle: string;
  category: PetCategory;
  swatch: string;
  has2dSprite?: boolean;
}

export const PET_CATALOG: PetMeta[] = [
  // Cats
  { key: "black", name: "Midnight", subtitle: "Mèo đen gốc", category: "cats", swatch: "#0A0A0D" },
  { key: "orange", name: "Marmalade", subtitle: "Mèo cam sọc", category: "cats", swatch: "#F08C2E" },
  { key: "tuxedo", name: "Tuxedo", subtitle: "Nơ đỏ", category: "cats", swatch: "#17181C" },
  { key: "calico", name: "Calico", subtitle: "Tam thể", category: "cats", swatch: "#E58A3A" },
  { key: "ragdoll", name: "Ragdoll", subtitle: "Mắt xanh", category: "cats", swatch: "#EFE2CC" },
  { key: "gray", name: "Smoke", subtitle: "Xám mập", category: "cats", swatch: "#8E97A3" },
  { key: "white", name: "Snow", subtitle: "Trắng tinh", category: "cats", swatch: "#F8F8F5" },
  { key: "cream", name: "Cream", subtitle: "Màu kem", category: "cats", swatch: "#F3E0C4" },
  { key: "mochi", name: "Mochi", subtitle: "Hồng dễ thương", category: "cats", swatch: "#F7BDD0" },
  { key: "galaxy", name: "Galaxy", subtitle: "Dải ngân hà", category: "cats", swatch: "#4F3B9E" },
  { key: "shorthair", name: "BSH", subtitle: "Anh lông ngắn", category: "cats", swatch: "#7D8794" },
  // Dogs
  { key: "samoyed", name: "Cún Trắng", subtitle: "Samoyed", category: "dogs", swatch: "#FFFFFF", has2dSprite: true },
  { key: "shiba", name: "Shiba", subtitle: "Vàng kem", category: "dogs", swatch: "#F29B38", has2dSprite: true },
  { key: "corgi", name: "Corgi", subtitle: "Tai to chân ngắn", category: "dogs", swatch: "#EB9338", has2dSprite: true },
  { key: "shiba_black", name: "Shiba Đen", subtitle: "Kuro Shiba", category: "dogs", swatch: "#2E2D36", has2dSprite: true },
  { key: "golden", name: "Cún Kem", subtitle: "Tai cụp", category: "dogs", swatch: "#F2C26B", has2dSprite: true },
  { key: "puppy3d", name: "Puppy", subtitle: "Tai dài cổ điển", category: "dogs", swatch: "#C97A3E" },
  // Wild
  { key: "capybara", name: "Capybara", subtitle: "Thân tròn + quýt", category: "wild", swatch: "#B48358" },
  { key: "otter", name: "Rái cá", subtitle: "Thân dài cute", category: "wild", swatch: "#7C5943" },
  { key: "panda", name: "Panda", subtitle: "Gấu trúc mập", category: "wild", swatch: "#23222A" },
  { key: "kitsune", name: "Fox", subtitle: "Cáo đuôi xù", category: "wild", swatch: "#E2642B" },
  // Custom
  { key: "custom_dog", name: "Custom 2×2", subtitle: "Sprite tự tải", category: "custom", swatch: "#7C72F2", has2dSprite: true },
];
