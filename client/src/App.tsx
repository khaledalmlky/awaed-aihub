import { Switch, Route, useLocation } from "wouter";
import { useEffect } from "react";
import { Toaster as SonnerToaster } from "sonner";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/lib/auth-context";
import { ThemeProvider } from "@/lib/theme-context";
import NotFound from "@/pages/not-found";
import Login from "@/pages/login";
import Register from "@/pages/register";
import ForgotPassword from "@/pages/forgot-password";
import PendingApproval from "@/pages/pending-approval";
import Dashboard from "@/pages/dashboard";
import BusinessAnalyzer from "@/pages/business-analyzer";
import CampaignBrain from "@/pages/campaign-brain";
import ContentStudio from "@/pages/content-studio";
import SmartAnalyzer from "@/pages/smart-analyzer";
import CampaignPlanner from "@/pages/campaign-planner";
import PerformanceAnalyzer from "@/pages/performance-analyzer";
import NonprofitStudio from "@/pages/nonprofit-studio";
import VirtualOffice from "@/pages/virtual-office";
import AdminUsers from "@/pages/admin/users";
import ProtectedAdminRoute from "@/lib/protected-admin-route";

function ScrollToTop() {
  const [location] = useLocation();
  
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);
  
  return null;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/register" component={Register} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/pending-approval" component={PendingApproval} />
      <Route path="/" component={Dashboard} />
      <Route path="/business-analyzer" component={BusinessAnalyzer} />
      <Route path="/campaign-brain" component={CampaignBrain} />
      <Route path="/content-studio" component={ContentStudio} />
      <Route path="/smart-analyzer" component={SmartAnalyzer} />
      <Route path="/campaign-planner" component={CampaignPlanner} />
      <Route path="/performance-analyzer" component={PerformanceAnalyzer} />
      <Route path="/nonprofit-studio" component={NonprofitStudio} />
      <Route path="/virtual-office" component={VirtualOffice} />
      <Route path="/admin/users">
        {() => (
          <ProtectedAdminRoute>
            <AdminUsers />
          </ProtectedAdminRoute>
        )}
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <TooltipProvider>
            <ScrollToTop />
            <Toaster />
            <SonnerToaster richColors position="top-center" />
            <Router />
          </TooltipProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
