import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pickDocuments, pickPhotos } from '../lib/attachmentDevice';
import type { PickedFile } from '../lib/attachments';
import { strings } from '../lib/i18n';
import { useAppTheme } from '../lib/theme';

/** Where a file for the message comes from: the photo library or the phone's files. */
export function AttachMenu({
  open,
  onClose,
  onPicked,
  onFailed,
}: {
  open: boolean;
  onClose: () => void;
  onPicked: (files: PickedFile[]) => void;
  onFailed: () => void;
}) {
  const { c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const t = strings();
  if (!open) return null;

  // The sheet leaves only once the picker is done: iOS cannot put a picker on
  // top of a sheet that is on its way out.
  const choose = async (pick: () => Promise<PickedFile[]>) => {
    try {
      const picked = await pick();
      if (picked.length > 0) onPicked(picked);
    } catch {
      onFailed();
    } finally {
      onClose();
    }
  };

  const option = (icon: 'image-outline' | 'document-outline', label: string, pick: () => Promise<PickedFile[]>) => (
    <Pressable accessibilityRole="button" onPress={() => void choose(pick)} style={styles.option}>
      <Ionicons name={icon} size={22} color={c.muted} />
      <Text style={{ color: c.text, fontSize: 16 }}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t.close} accessibilityRole="button" style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: c.card, paddingBottom: insets.bottom + 8 }]}>
        {option('image-outline', t.attachPhotos, pickPhotos)}
        {option('document-outline', t.attachFile, pickDocuments)}
      </View>
    </Modal>
  );
}

/** What will be sent with the message, each with a way to take it off again. */
export function AttachedFiles({ files, disabled, onRemove }: { files: readonly PickedFile[]; disabled: boolean; onRemove: (uri: string) => void }) {
  const { c } = useAppTheme();
  const t = strings();
  if (files.length === 0) return null;
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {files.map((f) => (
        <View key={f.uri} style={[styles.chip, { backgroundColor: c.subtle }]}>
          <Ionicons name={f.type.startsWith('image/') ? 'image-outline' : 'document-outline'} size={16} color={c.muted} />
          <Text style={[styles.chipText, { color: c.text }]} numberOfLines={1}>
            {f.name}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.removeFile.replace('{name}', f.name)}
            disabled={disabled}
            hitSlop={8}
            onPress={() => onRemove(f.uri)}
            style={styles.remove}
          >
            <Ionicons name="close" size={16} color={c.muted} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { paddingTop: 8, paddingHorizontal: 16 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52 },
  chips: { gap: 8, paddingVertical: 4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, borderRadius: 16, maxWidth: 220 },
  chipText: { fontSize: 13, flexShrink: 1 },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
