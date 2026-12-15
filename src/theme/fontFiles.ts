import * as Font from 'expo-font';

import type { Design } from './design';

export const FONTS: { value: Design['font']; label: string }[] = [
  { value: 'standard', label: 'Standard' },
  { value: 'rund', label: 'Rund (Nunito)' },
  { value: 'schmal', label: 'Schmal (Roboto Condensed)' },
  { value: 'kraeftig', label: 'Kräftig (Poppins)' },
];

/** Mitgelieferte Schriften (Open Font License), je Stärke eine Datei; Namen wie in `fontName`. */
const FILES: Record<Exclude<Design['font'], 'standard'>, Record<string, number>> = {
  rund: {
    'rund-400': require('@expo-google-fonts/nunito/400Regular/Nunito_400Regular.ttf'),
    'rund-600': require('@expo-google-fonts/nunito/600SemiBold/Nunito_600SemiBold.ttf'),
    'rund-700': require('@expo-google-fonts/nunito/700Bold/Nunito_700Bold.ttf'),
  },
  schmal: {
    'schmal-400': require('@expo-google-fonts/roboto-condensed/400Regular/RobotoCondensed_400Regular.ttf'),
    'schmal-600': require('@expo-google-fonts/roboto-condensed/600SemiBold/RobotoCondensed_600SemiBold.ttf'),
    'schmal-700': require('@expo-google-fonts/roboto-condensed/700Bold/RobotoCondensed_700Bold.ttf'),
  },
  kraeftig: {
    'kraeftig-400': require('@expo-google-fonts/poppins/400Regular/Poppins_400Regular.ttf'),
    'kraeftig-600': require('@expo-google-fonts/poppins/600SemiBold/Poppins_600SemiBold.ttf'),
    'kraeftig-700': require('@expo-google-fonts/poppins/700Bold/Poppins_700Bold.ttf'),
  },
};

export const loadFont = (font: Design['font']): Promise<void> => (font === 'standard' ? Promise.resolve() : Font.loadAsync(FILES[font]));
