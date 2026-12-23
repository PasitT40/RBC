import { useCategoriesFirestore } from "./useCategoriesFirestore";
import { useDashboardFirestore } from "./useDashboardFirestore";
import { useOrdersFirestore } from "./useOrdersFirestore";
import { useProductsFirestore } from "./useProductsFirestore";
import { useSiteSettingsFirestore } from "./useSiteSettingsFirestore";

export function useBackofficeFirestore() {
  const { getCategoriesPage, getSubcategoriesPage, getCategories, getBrandsByCategory } = useCategoriesFirestore();
  const { getProductsPage, getProducts, getProductById, createProduct, updateProduct, deleteProduct, restoreProduct, countProductsInCategory, countProductsInBrand, toggleShow, setReserved, setActive } = useProductsFirestore();
  const { getReportPage, confirmSale, undoSale } = useOrdersFirestore();
  const { getDashboardStats, getDashboardBrandStats } = useDashboardFirestore();
  const { getSiteSettings, updateSiteSettings } = useSiteSettingsFirestore();

  return {
    // Categories & Brands
    getCategoriesPage,
    getSubcategoriesPage,
    getCategories,
    getBrandsByCategory,
    
    // Products
    getProductsPage,
    getProducts,
    getProductById,
    createProduct,
    updateProduct,
    deleteProduct,
    restoreProduct,
    countProductsInCategory,
    countProductsInBrand,
    toggleShow,
    setReserved,
    setActive,
    
    // Orders & Sales
    getReportPage,
    confirmSale,
    undoSale,
    
    // Dashboard Stats
    getDashboardStats,
    getDashboardBrandStats,

    // Site Settings
    getSiteSettings,
    updateSiteSettings,
  };
}
