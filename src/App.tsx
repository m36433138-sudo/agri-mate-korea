import { Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { warm3d } from "@/components/model3d/lazy3d";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { forgetUserOnSignOut } from "@/lib/forgetUser";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import Layout from "@/components/Layout";
import ProtectedRoute from "@/components/ProtectedRoute";
import BackendHealthMonitor from "@/components/BackendHealthMonitor";
import { useUserRole } from "@/hooks/useUserRole";

// 페이지 lazy loading - 첫 방문 시에만 JS 로드
const Auth = lazy(() => import("@/pages/Auth"));
const loadDashboard = () => import("@/pages/Index");
const Dashboard = lazy(loadDashboard);
// 홈으로 들어올 때는 로그인·권한 확인을 기다리는 동안 홈 화면 파일을 미리 받아 둔다 (순서대로 기다리지 않게)
if (typeof window !== "undefined" && window.location.pathname === "/") void loadDashboard().catch(() => {});
const CustomerHome = lazy(() => import("@/pages/CustomerHome"));
const MachinesList = lazy(() => import("@/pages/MachinesList"));
const MachineDetail = lazy(() => import("@/pages/MachineDetail"));
const UsedMachinesPage = lazy(() => import("@/pages/UsedMachinesPage"));
const CustomersList = lazy(() => import("@/pages/CustomersList"));
const CustomerDetail = lazy(() => import("@/pages/CustomerDetail"));
const RepairsList = lazy(() => import("@/pages/RepairsList"));
const PartsList = lazy(() => import("@/pages/PartsList"));
const RepairTemplates = lazy(() => import("@/pages/RepairTemplates"));
const ChatBot = lazy(() => import("@/pages/ChatBot"));
const UserManagement = lazy(() => import("@/pages/UserManagement"));
const MyPage = lazy(() => import("@/pages/MyPage"));
const OperationsDashboard = lazy(() => import("@/pages/OperationsDashboard"));
const OvertimeDashboard = lazy(() => import("@/pages/OvertimeDashboard"));
const RepairStats = lazy(() => import("@/pages/RepairStats"));
const OnsiteRepairs = lazy(() => import("@/pages/OnsiteRepairs"));
const FirstServicePage = lazy(() => import("@/pages/FirstServicePage"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const WorkspacePage = lazy(() => import("@/components/workspace/WorkspacePage"));
const VendorsList = lazy(() => import("@/pages/VendorsList"));
const VendorDetail = lazy(() => import("@/pages/VendorDetail"));
const AssetsPage = lazy(() => import("@/pages/AssetsPage"));
const LocationHistory = lazy(() => import("@/pages/LocationHistory"));
const QuotesList = lazy(() => import("@/pages/QuotesList"));
const QuoteEditor = lazy(() => import("@/pages/QuoteEditor"));
const PartsQuoteEditor = lazy(() => import("@/pages/PartsQuoteEditor"));
const QuoteProducts = lazy(() => import("@/pages/QuoteProducts"));
const QuoteCompanies = lazy(() => import("@/pages/QuoteCompanies"));
const AttachmentsCatalog = lazy(() => import("@/pages/AttachmentsCatalog"));
const KnowledgeBase = lazy(() => import("@/pages/KnowledgeBase"));
const InsuranceRepairs = lazy(() => import("@/pages/InsuranceRepairs"));
const Messenger = lazy(() => import("@/pages/Messenger"));
const AppSettings = lazy(() => import("@/pages/AppSettings"));
const ErrorCodeLog = lazy(() => import("@/pages/ErrorCodeLog"));
const BladeSharpening = lazy(() => import("@/pages/BladeSharpening"));
const ReceivablesPage = lazy(() => import("@/pages/ReceivablesPage"));
const DiagramsPage = lazy(() => import("@/pages/DiagramsPage"));
// 3D는 화면 코드·그리는 코드·모형 파일을 같이 받는다 (차례로 받으면 그만큼 늦게 뜬다)
const Model3dPage = lazy(() => { warm3d(window.location.pathname + window.location.search); return import("@/pages/Model3dPage"); });
const Jd3dPage = lazy(() => { warm3d(window.location.pathname); return import("@/pages/Jd3dPage"); });
const Machine3dPage = lazy(() => { warm3d(window.location.pathname + window.location.search); return import("@/pages/Machine3dPage"); });
const ExpensesPage = lazy(() => import("@/pages/ExpensesPage"));
const PurchasesPage = lazy(() => import("@/pages/PurchasesPage"));
const PartSalesPage = lazy(() => import("@/pages/PartSalesPage"));
const HRPage = lazy(() => import("@/pages/HRPage"));
const MyLeave = lazy(() => import("@/pages/MyLeave"));
const CompanyCalendar = lazy(() => import("@/pages/CompanyCalendar"));
const DuePage = lazy(() => import("@/pages/DuePage"));
const ManagementPage = lazy(() => import("@/pages/ManagementPage"));
const WorkGuidePage = lazy(() => import("@/pages/WorkGuidePage"));
const FlowPage = lazy(() => import("@/pages/FlowPage"));
const AuditLog = lazy(() => import("@/pages/AuditLog"));
const TrashPage = lazy(() => import("@/pages/TrashPage"));
const AccountingPage = lazy(() => import("@/pages/AccountingPage"));
const BooksPage = lazy(() => import("@/pages/BooksPage"));
const PriceBookPage = lazy(() => import("@/pages/PriceBookPage"));
const PayrollPage = lazy(() => import("@/pages/PayrollPage"));
const MyPayPage = lazy(() => import("@/pages/MyPayPage"));
const DocumentsPage = lazy(() => import("@/pages/DocumentsPage"));
const MyDocsPage = lazy(() => import("@/pages/MyDocsPage"));
const PrivacyPage = lazy(() => import("@/pages/PrivacyPage"));
const AiBooksPage = lazy(() => import("@/pages/AiBooksPage"));
const BankPage = lazy(() => import("@/pages/BankPage"));
const AiUsage = lazy(() => import("@/pages/AiUsage"));
const AppUpdates = lazy(() => import("@/pages/AppUpdates"));

// QueryClient - 캐시 설정으로 페이지 이동 시 재요청 최소화
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2,   // 2분간 fresh → 페이지 재방문 시 즉시 표시
      gcTime: 1000 * 60 * 10,     // 10분간 캐시 유지
      retry: 1,                    // 실패 시 1회만 재시도
      refetchOnWindowFocus: false, // 탭 전환 시 불필요한 재요청 방지
    },
  },
});

// 로그아웃·사람 바뀜: 앞 사람이 본 자료를 지운다
forgetUserOnSignOut(queryClient);

// 페이지 전환 로딩 스피너
function PageLoader() {
  return (
    <div className="flex items-center justify-center h-[60vh]">
      <div className="w-6 h-6 rounded-full border-2 border-primary border-t-transparent animate-spin" />
    </div>
  );
}

function HomePage() {
  const { isCustomer, isLoading } = useUserRole();
  if (isLoading) return <PageLoader />;
  return isCustomer ? <CustomerHome /> : <Dashboard />;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
   <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} storageKey="agrimate-theme">
    <TooltipProvider>
      <Toaster />
      {/* sonner 알림(매입·미수금 등 여러 화면의 저장·오류 안내) — 없으면 toast.error가 아무것도 안 보인다 */}
      <Sonner position="top-center" richColors closeButton offset="calc(12px + var(--sat, 0px))" />
      {/* false: 메뉴를 누르면 새 화면을 받는 동안 바로 「불러오는 중」이 보인다 (기본값은 다 받을 때까지 옛 화면에 멈춰 보임) */}
      <BrowserRouter useTransitions={false}>
        <BackendHealthMonitor />
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/auth" element={<Auth />} />
            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  <Layout>
                    <Suspense fallback={<PageLoader />}>
                      <Routes>
                        <Route path="/" element={<HomePage />} />
                        <Route path="/dashboard/operations" element={<ProtectedRoute requiredPermission="view_operations"><OperationsDashboard /></ProtectedRoute>} />
                        <Route path="/dashboard/stats" element={<ProtectedRoute requiredPermission="view_stats"><RepairStats /></ProtectedRoute>} />
                        <Route path="/hr" element={<ProtectedRoute allowedRoles={["admin"]}><HRPage /></ProtectedRoute>} />
                        <Route path="/audit" element={<ProtectedRoute allowedRoles={["admin"]}><AuditLog /></ProtectedRoute>} />
                        <Route path="/trash" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><TrashPage /></ProtectedRoute>} />
                        <Route path="/ai-usage" element={<ProtectedRoute allowedRoles={["admin"]}><AiUsage /></ProtectedRoute>} />
                        <Route path="/updates" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><AppUpdates /></ProtectedRoute>} />
                        <Route path="/guide" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><WorkGuidePage /></ProtectedRoute>} />
                        <Route path="/flow" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><FlowPage /></ProtectedRoute>} />
                        <Route path="/flow/run/:id" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><FlowPage /></ProtectedRoute>} />
                        <Route path="/flow/:key" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><FlowPage /></ProtectedRoute>} />
                        <Route path="/leave" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><MyLeave /></ProtectedRoute>} />
                        <Route path="/management" element={<ProtectedRoute requiredPermission="view_management"><ManagementPage /></ProtectedRoute>} />
                        <Route path="/due" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><DuePage /></ProtectedRoute>} />
                        <Route path="/my-pay" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><MyPayPage /></ProtectedRoute>} />
                        <Route path="/my-docs" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><MyDocsPage /></ProtectedRoute>} />
                        <Route path="/documents" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><DocumentsPage /></ProtectedRoute>} />
                        <Route path="/privacy" element={<ProtectedRoute allowedRoles={["admin"]}><PrivacyPage /></ProtectedRoute>} />
                        <Route path="/payroll" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><PayrollPage /></ProtectedRoute>} />
                        <Route path="/calendar" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><CompanyCalendar /></ProtectedRoute>} />
                        <Route path="/dashboard/overtime" element={<ProtectedRoute requiredPermission="view_overtime"><OvertimeDashboard /></ProtectedRoute>} />
                        <Route path="/onsite-repairs" element={<ProtectedRoute requiredPermission="view_onsite"><OnsiteRepairs /></ProtectedRoute>} />
                        <Route path="/machines" element={<ProtectedRoute requiredPermission="view_machines"><MachinesList /></ProtectedRoute>} />
                        <Route path="/machines/:id" element={<ProtectedRoute requiredPermission="view_machines"><MachineDetail /></ProtectedRoute>} />
                        <Route path="/used-machines" element={<ProtectedRoute requiredPermission="view_machines"><UsedMachinesPage /></ProtectedRoute>} />
                        <Route path="/attachments" element={<ProtectedRoute requiredPermission="view_attachments"><AttachmentsCatalog /></ProtectedRoute>} />
                        <Route path="/customers" element={<ProtectedRoute requiredPermission="view_customers"><CustomersList /></ProtectedRoute>} />
                        <Route path="/customers/:id" element={<ProtectedRoute requiredPermission="view_customers"><CustomerDetail /></ProtectedRoute>} />
                        <Route path="/repairs" element={<ProtectedRoute requiredPermission="view_repairs"><RepairsList /></ProtectedRoute>} />
                        <Route path="/error-codes" element={<ProtectedRoute requiredPermission="view_error_codes"><ErrorCodeLog /></ProtectedRoute>} />
                        <Route path="/first-service" element={<ProtectedRoute requiredPermission="view_first_service"><FirstServicePage /></ProtectedRoute>} />
                        <Route path="/blades" element={<ProtectedRoute><BladeSharpening /></ProtectedRoute>} />
                        <Route path="/receivables" element={<ProtectedRoute requiredPermission="view_receivables"><ReceivablesPage /></ProtectedRoute>} />
                        <Route path="/expenses" element={<ProtectedRoute requiredPermission="view_expenses"><ExpensesPage /></ProtectedRoute>} />
                        <Route path="/purchases" element={<ProtectedRoute requiredPermission="view_purchases"><PurchasesPage /></ProtectedRoute>} />
                        <Route path="/parts" element={<ProtectedRoute requiredPermission="view_parts"><PartsList /></ProtectedRoute>} />
                        <Route path="/part-sales" element={<ProtectedRoute requiredPermission="view_part_sales"><PartSalesPage /></ProtectedRoute>} />
                        <Route path="/diagrams" element={<ProtectedRoute requiredPermission="view_diagrams"><DiagramsPage /></ProtectedRoute>} />
                        <Route path="/diagrams/yr8d3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="yr8d" id="yr8d" /></ProtectedRoute>} />
                        <Route path="/diagrams/axle3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Model3dPage key="axle" id="axle" /></ProtectedRoute>} />
                        <Route path="/diagrams/planting3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Model3dPage key="planting" id="planting" /></ProtectedRoute>} />
                        <Route path="/diagrams/shafts3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Model3dPage key="shafts" id="shafts" /></ProtectedRoute>} />
                        <Route path="/diagrams/yr6d3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="yr6d" id="yr6d" /></ProtectedRoute>} />
                        <Route path="/diagrams/vp60-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="vp60" id="vp60" /></ProtectedRoute>} />
                        <Route path="/diagrams/vp80-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="vp80" id="vp80" /></ProtectedRoute>} />
                        <Route path="/diagrams/yh1150-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="yh1150" id="yh1150" /></ProtectedRoute>} />
                        <Route path="/diagrams/yh700m-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="yh700m" id="yh700m" /></ProtectedRoute>} />
                        <Route path="/diagrams/srf6000-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="srf6000" id="srf6000" /></ProtectedRoute>} />
                        <Route path="/diagrams/yt490-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="yt490" id="yt490" /></ProtectedRoute>} />
                        <Route path="/diagrams/jd6m-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Jd3dPage /></ProtectedRoute>} />
                        <Route path="/diagrams/ym359-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="ym359" id="ym359" /></ProtectedRoute>} />
                        <Route path="/diagrams/wlz6100-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="wlz6100" id="wlz6100" /></ProtectedRoute>} />
                        <Route path="/diagrams/yh6115-3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="yh6115all" id="yh6115all" /></ProtectedRoute>} />
                        <Route path="/diagrams/yh6115-head3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Machine3dPage key="yh6115" id="yh6115" /></ProtectedRoute>} />
                        <Route path="/diagrams/yr6d-axle3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Model3dPage key="axle6" id="axle6" /></ProtectedRoute>} />
                        <Route path="/diagrams/yr6d-planting3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Model3dPage key="planting6" id="planting6" /></ProtectedRoute>} />
                        <Route path="/diagrams/yr6d-shafts3d" element={<ProtectedRoute requiredPermission="view_diagrams"><Model3dPage key="shafts6" id="shafts6" /></ProtectedRoute>} />
                        <Route path="/repair-templates" element={<ProtectedRoute requiredPermission="view_repair_templates"><RepairTemplates /></ProtectedRoute>} />
                        <Route path="/chat" element={<ProtectedRoute allowedRoles={["admin", "employee"]}><ChatBot /></ProtectedRoute>} />
                        <Route path="/knowledge" element={<ProtectedRoute requiredPermission="view_knowledge"><KnowledgeBase /></ProtectedRoute>} />
                        <Route path="/users" element={
                          <ProtectedRoute allowedRoles={["admin"]}>
                            <UserManagement />
                          </ProtectedRoute>
                        } />
                        <Route path="/workspace" element={<WorkspacePage />} />
                        <Route path="/messenger" element={<Messenger />} />
                        <Route path="/app-settings" element={<AppSettings />} />
                        <Route path="/vendors" element={<ProtectedRoute requiredPermission="view_vendors"><VendorsList /></ProtectedRoute>} />
                        <Route path="/vendors/:id" element={<ProtectedRoute requiredPermission="view_vendors"><VendorDetail /></ProtectedRoute>} />
                        <Route path="/assets" element={<ProtectedRoute requiredPermission="view_assets"><AssetsPage /></ProtectedRoute>} />

                        <Route path="/location-history" element={
                          <ProtectedRoute allowedRoles={["admin"]}>
                            <LocationHistory />
                          </ProtectedRoute>
                        } />
                        <Route path="/my-page" element={<MyPage />} />
                        <Route path="/insurance-repairs" element={<ProtectedRoute requiredPermission="view_insurance"><InsuranceRepairs /></ProtectedRoute>} />
                        <Route path="/quotes" element={<ProtectedRoute requiredPermission="view_quotes"><QuotesList /></ProtectedRoute>} />
                        <Route path="/quotes/new" element={<ProtectedRoute requiredPermission="manage_quotes"><QuoteEditor /></ProtectedRoute>} />
                        <Route path="/quotes/parts/new" element={<ProtectedRoute requiredPermission="manage_quotes"><PartsQuoteEditor /></ProtectedRoute>} />
                        <Route path="/quotes/parts/:id" element={<ProtectedRoute requiredPermission="view_quotes"><PartsQuoteEditor /></ProtectedRoute>} />
                        <Route path="/quotes/products" element={<ProtectedRoute requiredPermission="manage_quotes"><QuoteProducts /></ProtectedRoute>} />
                        <Route path="/quotes/companies" element={
                          <ProtectedRoute allowedRoles={["admin"]}><QuoteCompanies /></ProtectedRoute>
                        } />
                        <Route path="/quotes/:id" element={<ProtectedRoute requiredPermission="view_quotes"><QuoteEditor /></ProtectedRoute>} />

                        <Route path="/ai-books" element={<ProtectedRoute><AiBooksPage /></ProtectedRoute>} />
                        <Route path="/bank" element={<ProtectedRoute requiredPermission="view_bank"><BankPage /></ProtectedRoute>} />
                        <Route path="/accounting" element={<ProtectedRoute requiredPermission="view_accounting"><AccountingPage /></ProtectedRoute>} />
                        <Route path="/books" element={<ProtectedRoute requiredPermission="view_accounting"><BooksPage /></ProtectedRoute>} />
                        <Route path="/price-book" element={<ProtectedRoute><PriceBookPage /></ProtectedRoute>} />
                        <Route path="/banking" element={<Navigate to="/" replace />} />
                        <Route path="*" element={<NotFound />} />
                      </Routes>
                    </Suspense>
                  </Layout>
                </ProtectedRoute>
              }
            />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </TooltipProvider>
   </ThemeProvider>
  </QueryClientProvider>
);

export default App;
