import { loginWithFirebase, logoutApp } from './auth';
import { drawerAction } from '../ui/drawer-state';
import { requestPinBeforeConfig } from './pin';
import { openLockerSettingsModal } from './locker';
import { openLookupApiConfigModal } from './lookup-config';
import { openCustomerDataTableModal } from './lookup-api';
import { modalIsOpen } from '../core/modals';
import { askPinForCustomerTable } from './customer-table';
import { toggleBiometricUnlock } from './biometric';
import { firebaseState } from '../core/state';
import { showLoginModalWithPrefill } from './session';
import { openModalHelper, closeModal } from '../ui/modal';

export function submitLoginForm(event?: { preventDefault(): void }) {
    if (event) event.preventDefault();
    loginWithFirebase();
}

export function drawerConfigFlow() {
    drawerAction(function () { requestPinBeforeConfig(null, 'config'); });
}

export function drawerLockerSettingsFlow() {
    drawerAction(function () { requestPinBeforeConfig(openLockerSettingsModal, 'locker'); });
}

export function drawerLookupApiFlow() {
    drawerAction(function () { requestPinBeforeConfig(openLookupApiConfigModal, 'lookupApi'); });
}

export function drawerCustomerTableFlow() {
    drawerAction(function () {
        openCustomerDataTableModal();
        if (modalIsOpen('customerDataTableModal')) askPinForCustomerTable();
    });
}

export function drawerBiometricFlow() {
    drawerAction(toggleBiometricUnlock);
}

export function drawerAuthFlow() {
    drawerAction(firebaseState.authButtonIsLoggedIn ? promptLogout : showLoginModalWithPrefill);
}

export function promptLogout() {
    openModalHelper('logoutConfirmModal');
}

export function cancelLogout() {
    closeModal('logoutConfirmModal');
}

export function confirmLogout() {
    closeModal('logoutConfirmModal');
    logoutApp();
}
