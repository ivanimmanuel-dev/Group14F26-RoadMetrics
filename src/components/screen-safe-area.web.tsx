import { type ComponentProps } from 'react';
import { View } from 'react-native';

// SDK 58 Router leaves web safe-area spacing to CSS, including static exports.
export function ScreenSafeArea(props: ComponentProps<typeof View>) {
  return (
    <div
      style={{
        display: 'flex',
        flex: 1,
        boxSizing: 'border-box',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
      }}
    >
      <View {...props} />
    </div>
  );
}
