import { BootSplash } from './BootSplash';
import { AppLockScreen } from './AppLockScreen';
import { RecentPhonesDatalist } from './RecentPhonesDatalist';
import { AppNavbar } from './AppNavbar';
import { AppPages } from './AppPages';
import { PageTabBar } from './PageTabBar';
import { DrawerBackdrop } from './DrawerBackdrop';
import { SideDrawer } from './SideDrawer';
import { NotifyDrawer } from './NotifyDrawer';
import { PinModal } from './modals/PinModal';
import { PinSetupModal } from './modals/PinSetupModal';
import { ChangePinModal } from './modals/ChangePinModal';
import { ConfigModal } from './modals/ConfigModal';
import { ConfigQrScanModal } from './modals/ConfigQrScanModal';
import { ExchangeRateModal } from './modals/ExchangeRateModal';
import { LoginModal } from './modals/LoginModal';
import { ManualAdjustModal } from './modals/ManualAdjustModal';
import { PhoneModal } from './modals/PhoneModal';
import { ScanRemoveModal } from './modals/ScanRemoveModal';
import { ZtoPalmSignModal } from './modals/ZtoPalmSignModal';
import { PalmSignQueueModal } from './modals/PalmSignQueueModal';
import { ZtoSyncModal } from './modals/ZtoSyncModal';
import { ZtoListSyncModal } from './modals/ZtoListSyncModal';
import { EditPhoneModal } from './modals/EditPhoneModal';
import { CallMarkModal } from './modals/CallMarkModal';
import { EditBarcodePriceModal } from './modals/EditBarcodePriceModal';
import { ViewListModal } from './modals/ViewListModal';
import { DailyStatsModal } from './modals/DailyStatsModal';
import { CollectedStatsModal } from './modals/CollectedStatsModal';
import { CustomerDataTableModal } from './modals/CustomerDataTableModal';
import { RecentlyDeletedModal } from './modals/RecentlyDeletedModal';
import { RestoreWarningModal } from './modals/RestoreWarningModal';
import { LogoutConfirmModal } from './modals/LogoutConfirmModal';
import { PermanentDeleteWarningModal } from './modals/PermanentDeleteWarningModal';
import { ExportDataModal } from './modals/ExportDataModal';
import { MonthlyReportModal } from './modals/MonthlyReportModal';
import { PhoneSuggestBox } from './PhoneSuggestBox';
import { GlobalMoreMenu } from './GlobalMoreMenu';
import { ActivationModal } from './modals/ActivationModal';
import { LockerPickerModal } from './modals/LockerPickerModal';
import { LockerSettingsModal } from './modals/LockerSettingsModal';
import { LocationWarningModal } from './modals/LocationWarningModal';
import { BatchScanModal } from './modals/BatchScanModal';
import { ScanQueueModal } from './modals/ScanQueueModal';
import { NextStepModal } from './modals/NextStepModal';
import { AskModal } from './modals/AskModal';
import { ToastContainer } from './ToastContainer';
import { PdfExportPrintArea } from './PdfExportPrintArea';
import { LazyWindow } from './LazyWindow';
import { healthScreen, lookupScreen, sheetScreen } from '../later-screens';

export function AppShell() {
    return (
        <>
            <BootSplash />
            <AppLockScreen />
            <RecentPhonesDatalist />
            <AppNavbar />
            <AppPages />
            <PageTabBar />
            <DrawerBackdrop />
            <SideDrawer />
            <NotifyDrawer />
            <PinModal />
            <PinSetupModal />
            <ChangePinModal />
            <ConfigModal />
            <ConfigQrScanModal />
            <LazyWindow screen={lookupScreen} show={(parts) => <parts.LookupApiConfigModal />} />
            <LazyWindow screen={sheetScreen} show={(parts) => <parts.SheetImportModal />} />
            <ExchangeRateModal />
            <LoginModal />
            <ManualAdjustModal />
            <PhoneModal />
            <ScanRemoveModal />
            <ZtoSyncModal />
            <ZtoPalmSignModal />
            <PalmSignQueueModal />
            <ZtoListSyncModal />
            <EditPhoneModal />
            <CallMarkModal />
            <EditBarcodePriceModal />
            <ViewListModal />
            <DailyStatsModal />
            <CollectedStatsModal />
            <CustomerDataTableModal />
            <RecentlyDeletedModal />
            <RestoreWarningModal />
            <LogoutConfirmModal />
            <PermanentDeleteWarningModal />
            <ExportDataModal />
            <MonthlyReportModal />
            <PhoneSuggestBox />
            <GlobalMoreMenu />
            <ActivationModal />
            <LazyWindow screen={healthScreen} show={(parts) => <parts.HealthCheckModal />} />
            <LockerPickerModal />
            <LockerSettingsModal />
            <LocationWarningModal />
            <BatchScanModal />
            <ScanQueueModal />
            <NextStepModal />
            <AskModal />
            <ToastContainer />
            <PdfExportPrintArea />
        </>
    );
}
