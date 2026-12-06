import { render, screen } from '@testing-library/react-native';

import HomeScreen from '@/app/index';

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));

describe('HomeScreen', () => {
  it('shows the app name', async () => {
    await render(<HomeScreen />);
    expect(screen.getByText('InstaSupply')).toBeTruthy();
  });
});
