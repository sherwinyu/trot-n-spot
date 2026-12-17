import 'react-native-gesture-handler/jestSetup';
// Never send test traffic to a configured project.
delete process.env.EXPO_PUBLIC_POSTHOG_TOKEN;
// In-memory AsyncStorage mock (the package stopped shipping one in v3).
jest.mock('@react-native-async-storage/async-storage', () => {
  let store = {};
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key) => (key in store ? store[key] : null)),
      setItem: jest.fn(async (key, value) => {
        store[key] = value;
      }),
      removeItem: jest.fn(async (key) => {
        delete store[key];
      }),
      multiRemove: jest.fn(async (keys) => {
        for (const key of keys) delete store[key];
      }),
      clear: jest.fn(async () => {
        store = {};
      }),
      getAllKeys: jest.fn(async () => Object.keys(store)),
    },
  };
});
