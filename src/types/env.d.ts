declare module "react-native-config" {
  interface NativeConfig {
    AMPLITUDE_API_KEY: string;
    AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY: string;
    
    SENTRY_DSN: string;

    FREIGHTER_BACKEND_V1_PROD_URL: string;
    FREIGHTER_BACKEND_V1_STG_URL: string;
    FREIGHTER_BACKEND_V1_DEV_URL: string;

    FREIGHTER_BACKEND_V2_PROD_URL: string;
    FREIGHTER_BACKEND_V2_STG_URL: string;
    FREIGHTER_BACKEND_V2_DEV_URL: string;

    WALLET_KIT_PROJECT_ID_PROD: string;
    WALLET_KIT_MT_URL_PROD: string;
    WALLET_KIT_MT_ICON_PROD: string;
    WALLET_KIT_MT_NAME_PROD: string;
    WALLET_KIT_MT_DESCRIPTION_PROD: string;
    WALLET_KIT_MT_REDIRECT_NATIVE_PROD: string;

    WALLET_KIT_PROJECT_ID_DEV: string;
    WALLET_KIT_MT_URL_DEV: string;
    WALLET_KIT_MT_ICON_DEV: string;
    WALLET_KIT_MT_NAME_DEV: string;
    WALLET_KIT_MT_DESCRIPTION_DEV: string;
    WALLET_KIT_MT_REDIRECT_NATIVE_DEV: string;

    ANDROID_DEBUG_KEYSTORE_PASSWORD: string;
    ANDROID_DEBUG_KEYSTORE_ALIAS: string;
    ANDROID_DEV_KEYSTORE_PASSWORD: string;
    ANDROID_DEV_KEYSTORE_ALIAS: string;
    ANDROID_PROD_KEYSTORE_PASSWORD: string;
    ANDROID_PROD_KEYSTORE_ALIAS: string;

    MP_COLLECTIONS_ADDRESSES: string;

    // Optional, like the E2E_TEST keys: only the PR Preview workflows set it,
    // so it is absent from .env in every other build.
    IS_PREVIEW_BUILD: string;

    // Optional: the hosts remote banners may load images from. See
    // config/promoBanner.ts.
    PROMO_BANNER_IMAGE_HOSTS?: string;

    IS_E2E_TEST: string;
    E2E_TEST_RECOVERY_PHRASE: string;
    E2E_TEST_FUNDED_RECOVERY_PHRASE: string;
  }
  const Config: NativeConfig;
  export default Config;
}
