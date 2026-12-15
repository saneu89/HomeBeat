import { useState } from 'react';
import { FlatList, View } from 'react-native';

import { DetailScreen } from '@/components/DetailScreen';
import { SearchField } from '@/components/ui/SearchField';
import { SortChips } from '@/components/ui/SortChips';
import { StateView } from '@/components/ui/StateView';
import { TrackCard } from '@/components/ui/TrackCard';
import { useFollowedArtists } from '@/services/followStore';
import { foldText } from '@/services/matching';
import { longPressMenu } from '@/services/playlistStore';
import { openArtist } from '@/services/SuggestionService';
import { spacing } from '@/theme/theme';
import { themedStyles } from '@/theme/ThemeContext';
import { NAME_ORDERS, sortByName, type NameOrder } from '@/utils/sortName';

const ORDERS: { label: string; order: 'added' | NameOrder }[] = [{ label: 'Zuletzt hinzugefügt', order: 'added' }, ...NAME_ORDERS];
/** Ab mehr Künstlern gibt es ein Suchfeld. */
const SEARCH_FROM = 20;

/** Lieblingskünstler: antippen öffnet die Künstlerseite, gedrückt halten → „Nicht mehr folgen“. */
export default function ArtistsScreen() {
  const styles = useStyles();
  const artists = useFollowedArtists();
  const [order, setOrder] = useState<'added' | NameOrder>('added');
  const [query, setQuery] = useState('');

  const all = (artists ?? []).map((a) => a.item);
  const searchable = all.length > SEARCH_FROM;
  const found = searchable ? all.filter((a) => foldText(a.title).includes(foldText(query))) : all;
  const items = order === 'added' ? found : sortByName(found, order, (a) => a.title);

  return (
    <DetailScreen title="Lieblingskünstler">
      {all.length === 0 ? (
        <View style={styles.list}>
          {artists ? (
            <StateView kind="empty" icon="🎤" title="Noch keine Lieblingskünstler" message="Tippe auf „Folgen“ auf einer Künstlerseite." />
          ) : (
            <StateView kind="loading" />
          )}
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(a) => a.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          windowSize={7}
          ListHeaderComponent={
            <View style={styles.header}>
              {searchable ? (
                <SearchField value={query} onChangeText={setQuery} placeholder="Künstler suchen …" accessibilityLabel="Lieblingskünstler durchsuchen" />
              ) : null}
              <SortChips orders={ORDERS} value={order} onChange={setOrder} />
            </View>
          }
          ListEmptyComponent={<StateView kind="empty" icon="🤷" title="Keine Treffer" message="Versuch es mit einem anderen Namen." />}
          renderItem={({ item }) => (
            <TrackCard
              title={item.title}
              artworkUrl={item.artworkUrl}
              round
              fallbackIcon="🎤"
              meta="›"
              onPress={() => openArtist(item)}
              onLongPress={longPressMenu(item)}
            />
          )}
        />
      )}
    </DetailScreen>
  );
}

const useStyles = themedStyles(() => ({
  list: { paddingHorizontal: spacing.screen, paddingTop: spacing.xl, paddingBottom: spacing.xxxl, gap: spacing.md },
  header: { gap: spacing.lg, marginBottom: spacing.sm },
}));
