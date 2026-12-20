// The Vault page stays at /projects/vault/ but is not linked from any list for now (Amir, 2026-12-21).
export const vaultLink = { title: 'Vault', href: '/projects/vault/' };

// Place each standalone design in public/vault/<name>/ and link its index.html here.
export const designs: { title: string; href: string; description: string; image?: string; hoverImage?: string; liveSun?: boolean; viewer?: string; fullImage?: string }[] = [
  {
    title: 'Blue Orchid',
    viewer: 'orchid',
    href: '/vault/blue-flower/index.html',
    description: 'Blue petals and golden centers in a shifting breeze, drawn in ASCII.',
    hoverImage: '/vault/blue-flower/wind.webp',
    image: '/vault/blue-flower/cover.png',
  },
  {
    title: 'Colibri',
    viewer: 'bird',
    fullImage: '/vault/colibri/flight.webp',
    href: '/vault/colibri/index.html',
    description: 'A ruby-throated hummingbird hovering in colored ASCII.',
    image: '/vault/colibri/cover.png',
    hoverImage: '/vault/colibri/hover.webp',
  },
  {
    title: 'Sun',
    viewer: 'sun',
    href: '/vault/sun/index.html',
    description: 'A sculpted gold face with nine rays that curl like flames, drawn in ASCII.',
    image: '/vault/sun/cover.png',
    liveSun: true,
  },
];
