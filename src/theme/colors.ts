// Theme and design tokens for SmartCard BUS
// Based on DESIGN.md specification — WCAG AA verified for Light and Dark modes

export const Colors = {
  primary: '#003ec8',
  primaryContainer: '#0d53fc',
  onPrimary: '#ffffff',
  onPrimaryContainer: '#e0e3ff',
  primaryFixed: '#dde1ff',
  primaryFixedDim: '#b7c4ff',
  onPrimaryFixed: '#001452',
  onPrimaryFixedVariant: '#0038b7',

  secondary: '#006c4a',
  secondaryContainer: '#82f5c1',
  onSecondary: '#ffffff',
  onSecondaryContainer: '#005137',
  secondaryFixed: '#85f8c4',
  secondaryFixedDim: '#68dba9',
  onSecondaryFixed: '#002114',
  onSecondaryFixedVariant: '#005137',

  tertiary: '#8a5300',
  tertiaryContainer: '#ffedd5',
  onTertiary: '#ffffff',
  onTertiaryContainer: '#432500',
  tertiaryFixed: '#ffddb8',
  tertiaryFixedDim: '#ffb95f',
  onTertiaryFixed: '#2a1700',
  onTertiaryFixedVariant: '#653e00',

  surface: '#faf8ff',
  surfaceDim: '#d2d9f4',
  surfaceBright: '#faf8ff',
  surfaceVariant: '#dae2fd',
  surfaceContainerLowest: '#ffffff',
  surfaceContainerLow: '#f2f3ff',
  surfaceContainer: '#eaedff',
  surfaceContainerHigh: '#e2e7ff',
  surfaceContainerHighest: '#dae2fd',

  onSurface: '#131b2e',
  onSurfaceVariant: '#434656',
  inverseSurface: '#283044',
  inverseOnSurface: '#eef0ff',
  surfaceTint: '#004bee',

  outline: '#646a7d',
  outlineVariant: '#c3c5d9',

  error: '#ba1a1a',
  errorContainer: '#ffdad6',
  onError: '#ffffff',
  onErrorContainer: '#93000a',
};

export const DarkColors = {
  // Bright accessible blue: passes contrast on dark cards (#171c25+) AND bold white CTAs
  primary: '#4d88ff',
  primaryContainer: '#1d4ed8',
  onPrimary: '#ffffff',
  onPrimaryContainer: '#e0eaff',
  primaryFixed: '#1b356e',
  primaryFixedDim: '#27478f',
  onPrimaryFixed: '#dbeafe',
  onPrimaryFixedVariant: '#93c5fd',

  secondary: '#4ade9f',
  secondaryContainer: '#134232',
  onSecondary: '#042316',
  onSecondaryContainer: '#a7f3d0',
  secondaryFixed: '#134232',
  secondaryFixedDim: '#1e5b45',
  onSecondaryFixed: '#d1fae5',
  onSecondaryFixedVariant: '#6ee7b7',

  tertiary: '#f5b85c',
  tertiaryContainer: '#3f2a0d',
  onTertiary: '#2a1700',
  onTertiaryContainer: '#fde68a',
  tertiaryFixed: '#3f2a0d',
  tertiaryFixedDim: '#5c3d14',
  onTertiaryFixed: '#ffedd5',
  onTertiaryFixedVariant: '#fcd34d',

  surface: '#0f141e',
  surfaceDim: '#0b0f17',
  surfaceBright: '#2c3545',
  surfaceVariant: '#232c3b',
  surfaceContainerLowest: '#161c28',
  surfaceContainerLow: '#1c2433',
  surfaceContainer: '#222b3d',
  surfaceContainerHigh: '#2a354a',
  surfaceContainerHighest: '#344159',

  onSurface: '#f1f5f9',
  onSurfaceVariant: '#cbd5e1',
  inverseSurface: '#e2e8f0',
  inverseOnSurface: '#1e293b',
  surfaceTint: '#7aa7ff',

  outline: '#94a3b8',
  outlineVariant: '#3b4861',

  error: '#f87171',
  errorContainer: '#5c191f',
  onError: '#2b0709',
  onErrorContainer: '#fecaca',
} satisfies typeof Colors;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  margin: 16,
};

export const Radii = {
  sm: 4,
  md: 8,
  lg: 16,
  xl: 24,
  pill: 9999,
};
