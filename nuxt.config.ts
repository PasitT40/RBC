import tailwindcss from "@tailwindcss/vite";

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  app: {
    head: {
      htmlAttrs: { lang: "th" },
      script: [
        {
          // ตั้งธีมก่อนวาดหน้าแรก กันจอขาววาบ (key ต้องตรงกับ useThemeMode.ts)
          innerHTML:
            'try{if(localStorage.getItem("rbc-theme")==="dark"){var r=document.documentElement;r.setAttribute("data-theme","dark");r.style.colorScheme="dark"}}catch(e){}',
          tagPosition: "head",
          tagPriority: "critical",
        },
      ],
    },
  },
  modules: ["vuetify-nuxt-module", "nuxt-toast", "nuxt-echarts"],
  vuetify: {
    moduleOptions: {
      disableVuetifyStyles: true,
    },
    vuetifyOptions: {
      localeMessages: ["th"],
      locale: { locale: "th", fallback: "th" },
      theme: {
        defaultTheme: "light",
        themes: {
          light: {
            colors: {
              primary: "#f97316",
              "primary-darken-1": "#ea580c",
              secondary: "#64748b",
              error: "#ef4444",
              warning: "#f59e0b",
              success: "#22c55e",
              info: "#3b82f6",
              surface: "#ffffff",
              background: "#f8fafc",
              neutral: "#757575",
              panel: "#f5f5f5",
              "panel-soft": "#fafafa",
            },
          },
          // ค่าสีพื้นต้องตรงกับ token ธีมมืดใน app/assets/css/main.css
          dark: {
            dark: true,
            colors: {
              primary: "#f97316",
              "primary-darken-1": "#ea580c",
              secondary: "#94a3b8",
              error: "#f87171",
              warning: "#fbbf24",
              success: "#4ade80",
              info: "#60a5fa",
              surface: "#182130",
              "surface-bright": "#e6ecf4",
              background: "#0f1521",
              neutral: "#c3cedc",
              panel: "#1f2a3b",
              "panel-soft": "#1f2a3b",
            },
          },
        },
      },
      defaults: {
        VBtn: {
          rounded: "lg",
        },
        VCard: { rounded: "xl" },
        VTextField: { variant: "outlined", density: "comfortable", rounded: "lg" },
        VSelect: { variant: "outlined", density: "comfortable", rounded: "lg" },
        VTextarea: { variant: "outlined", density: "comfortable", rounded: "lg" },
        VDataTable: {
          density: 'comfortable',
        },
      },
    },
  },
  toast: {
    settings: {
      position: "topRight",
      timeout: 3000,
    },
  },
  echarts: {
    renderer: ["svg"],
    charts: ["BarChart"],
    components: ["DatasetComponent", "GridComponent", "TooltipComponent"],
  },
  vite: {
    plugins: [tailwindcss() as never],
  },
  css: ["vuetify/styles", "~/assets/css/main.css"],
  runtimeConfig: {
    public: {
      firebaseApiKey: process.env.NUXT_PUBLIC_FIREBASE_API_KEY,
      firebaseAuthDomain: process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      firebaseProjectId: process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID,
      firebaseStorageBucket: process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      firebaseStorageBucketProd:
        process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET_PROD || process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      firebaseStorageBucketDev:
        process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET_DEV || process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      firebaseMessagingSenderId: process.env.NUXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      firebaseAppId: process.env.NUXT_PUBLIC_FIREBASE_APP_ID,
      firebaseMeasurementId: process.env.NUXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
      firestoreDatabaseId: process.env.NUXT_PUBLIC_FIRESTORE_DATABASE_ID || "",
      // ที่อยู่หน้าร้าน ใช้ต่อเป็นลิงก์ในข้อความโพสต์ ว่างไว้ = ไม่ใส่ลิงก์
      storefrontUrl: process.env.NUXT_PUBLIC_STOREFRONT_URL || "",
    },
  },
});
