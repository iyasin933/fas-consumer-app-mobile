import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '@/types/navigation.types';

/** Opens the customer feedback form. */
export function useHomeSupportFab() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const onPress = useCallback(
    () => navigation.navigate('CustomerFeedback'),
    [navigation],
  );
  return { onPress };
}
