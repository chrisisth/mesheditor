/**
 * AI Quick Prompts Definition and Catalog.
 * Natural-language, pipeline-agnostic 3D modeling benchmarks covering
 * architecture, organic characters/creatures, hard-surface props, vehicles,
 * glass/emissive materials, nature/terrain, text-only prompts, and scene edits.
 */

export interface AIQuickPrompt {
  id: string;
  title: string;
  technique: string;
  category?: string;
  tag: string;
  description: string;
  prompt: string;
  image?: string;
  images?: string[];
}

export const AI_QUICK_PROMPTS: AIQuickPrompt[] = [
  {
    id: 'glass_skyscraper',
    title: 'Modern Glass Skyscraper',
    technique: 'architecture_modern',
    tag: 'Arch',
    category: 'Architecture & Facades',
    description: 'Curved glass tower with stepped green podium, reflecting pools & palm trees',
    prompt:
      'Build a modern curved blue-glass luxury skyscraper with a stepped circular landscaped podium, small reflecting pools, and palm trees around the plaza matching the reference image.',
    image: 'promptImages/glass_skyscraper.jpg',
  },
  {
    id: 'stone_watchtower',
    title: 'Medieval Stone Watchtower',
    technique: 'architecture_medieval',
    tag: 'Medieval',
    category: 'Architecture & Facades',
    description: 'Ashlar stone tower, arched wooden entrance, upper gallery & terracotta roof',
    prompt:
      'Build a medieval stone watchtower with warm weathered stonework, an arched wooden entrance door with stone steps, a projecting wooden upper gallery balcony, and a pitched terracotta tile roof matching the reference image.',
    image: 'promptImages/stone_watchtower.jpg',
  },
  {
    id: 'cinema_chair',
    title: 'Leather Cinema Armchair',
    technique: 'furniture',
    tag: 'Furniture',
    category: 'Hard-Surface & Furniture',
    description: 'Plush leather theater seat with cup holder and subtle floor accent lights',
    prompt:
      'Build a plush leather cinema armchair with a padded backrest, sculpted armrests, integrated cup holder, and subtle floor accent lights matching the reference image.',
    image: 'promptImages/cinema_chair.jpg',
  },
  {
    id: 'treasure_chest',
    title: 'Ornate Treasure Chest',
    technique: 'prop_pbr',
    tag: 'Prop',
    category: 'Hard-Surface & Props',
    description: 'Weathered oak planks, riveted forged-iron bands, brass lock & side handles',
    prompt:
      'Build an ornate medieval pirate treasure chest with weathered dark oak planks, riveted forged-iron reinforcement bands, a curved barrel lid, brushed brass lock plate, and metal side handles matching the reference image.',
    image: 'promptImages/treasure_chest.jpg',
  },
  {
    id: 'scifi_hoverbike',
    title: 'Retro Sci-Fi Hover Bike',
    technique: 'vehicle',
    tag: 'Vehicle',
    category: 'Vehicles & Sci-Fi',
    description: 'Glossy painted chassis, brushed steel frame, leather saddle & glowing thrusters',
    prompt:
      'Build a sleek retro sci-fi hover bike with a glossy red-orange painted metal chassis, brushed steel mechanical frame, stitched brown leather saddle, handlebars, and twin glowing cyan rear thrusters matching the reference image.',
    image: 'promptImages/scifi_hoverbike.jpg',
  },
  {
    id: 'potion_bottle',
    title: 'Alchemist Potion Bottle',
    technique: 'glass_emissive',
    tag: 'Glass',
    category: 'Glass, Metals & Emissive',
    description: 'Transparent bulbous glass flask, glowing cyan mana core, brass collar & cork',
    prompt:
      'Build an ornate fantasy alchemist glass potion bottle with a flared base, bulbous transparent glass body filled with glowing cyan liquid, a brass filigree collar, and a tapered cork stopper matching the reference image.',
    image: 'promptImages/potion_bottle.jpg',
  },
  {
    id: 'stylized_hero',
    title: 'Stylized Adventure Hero',
    technique: 'character',
    tag: 'Character',
    category: 'Characters & Creatures',
    description: 'Expressive stylized cartoon character in a neutral pose with cap & overalls',
    prompt:
      'Build a stylized cartoon adventure character in a clean neutral pose with an expressive face, cap, overalls, gloves, and sturdy boots matching the reference image.',
    image: 'promptImages/mario_tpose.png',
  },
  {
    id: 'baby_dragon',
    title: 'Cute Baby Dragon',
    technique: 'creature',
    tag: 'Creature',
    category: 'Characters & Creatures',
    description: 'Smooth sculpted emerald baby dragon with horns, wings, glossy eyes & curled tail',
    prompt:
      'Build a cute stylized emerald-green baby dragon sitting upright with smooth sculpted scales, small curved horns, folded bat-like wings, expressive glossy eyes, and a curled tail matching the reference image.',
    image: 'promptImages/baby_dragon.jpg',
  },
  {
    id: 'floating_island',
    title: 'Tropical Floating Island',
    technique: 'nature_diorama',
    tag: 'Nature',
    category: 'Nature & Terrain',
    description: 'Rocky cliff underside, grassy plateau, turquoise cove, palm trees & wooden dock',
    prompt:
      'Build a stylized tropical floating island diorama with a layered rocky cliff underside, lush grassy plateau, sandy cove with turquoise water pond, palm trees, bushes, and a small wooden dock matching the reference image.',
    image: 'promptImages/floating_island.jpg',
  },
  {
    id: 'text_only_cafe_kiosk',
    title: 'Street Espresso Kiosk (Text Only)',
    technique: 'text_to_3d',
    tag: 'Text-3D',
    category: 'Pure Text-to-3D Test',
    description: 'No reference image — tests pure text-to-3D architecture, signage & props',
    prompt:
      'Build a charming European street espresso kiosk with a dark green timber counter, striped fabric awning, brass espresso machine, glass pastry display case, hanging menu sign with 3D text "CAFE", and two small bistro stools.',
  },
  {
    id: 'scene_update_polish',
    title: 'Upgrade & Polish Scene',
    technique: 'scene_edit',
    tag: 'Edit',
    category: 'Scene Update & Iteration',
    description: 'Tests modifying an existing scene: add trim details, refine PBR & ground cleanly',
    prompt:
      'Inspect the current scene and upgrade it: add subtle architectural trim or surface details where appropriate, refine the PBR materials (roughness, metallic contrast, and micro-relief), and ensure all objects are cleanly grounded at Y = 0.',
  },
];

export function getAllQuickPrompts(): AIQuickPrompt[] {
  return AI_QUICK_PROMPTS;
}

export function getQuickPromptById(id: string): AIQuickPrompt | undefined {
  return AI_QUICK_PROMPTS.find((p) => p.id === id);
}

export function addQuickPrompt(prompt: AIQuickPrompt): void {
  const existingIdx = AI_QUICK_PROMPTS.findIndex((p) => p.id === prompt.id);
  if (existingIdx >= 0) {
    AI_QUICK_PROMPTS[existingIdx] = prompt;
  } else {
    AI_QUICK_PROMPTS.push(prompt);
  }
}

/**
 * Normalizes prompt image paths so they resolve consistently whether authored as:
 * - 'promptImages/my_image.png'
 * - 'src/promptImages/my_image.png'
 * - './promptImages/my_image.png'
 * - 'my_image.png' (automatically mapped to promptImages/...)
 * - 'screenshots/my_image.jpg'
 * - full http(s):// or data: URLs
 */
export function normalizePromptImageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  // Preserve absolute URLs, data URIs, blob URIs
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }

  let clean = trimmed.startsWith('./') ? trimmed.slice(2) : trimmed;

  // Rewrite src/promptImages/ -> promptImages/
  if (clean.startsWith('src/promptImages/')) {
    clean = clean.replace('src/promptImages/', 'promptImages/');
  }

  // If bare filename without any directory slash, default to promptImages/
  if (!clean.includes('/')) {
    clean = 'promptImages/' + clean;
  }

  return clean;
}
