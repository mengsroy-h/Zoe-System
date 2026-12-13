import type { ConnectionInfo, NiimbotAbstractClient } from '@mmote/niimbluelib';
import { noteAppLockExcuse } from '../features/app-lock';
import { isNativeAndroid } from './native';

export type LabelPrinterSupport = 'native' | 'web' | 'none';

export function labelPrinterSupport(): LabelPrinterSupport {
    if (isNativeAndroid()) return 'native';
    try {
        const bt = (window.navigator as any).bluetooth;
        return bt && typeof bt.requestDevice === 'function' ? 'web' : 'none';
    } catch {
        return 'none';
    }
}

export const NIIMBOT_BLE_SERVICES: readonly string[] = ['e7810a71-73ae-499d-8c15-faa9aef0c3f2'];

const BLE_SIG_BASE = '-0000-1000-8000-00805f9b34fb';

export function niimbotServiceRank(uuid: string, preferred: readonly string[]): number {
    const id = String(uuid || '').toLowerCase();
    if (preferred.some((p) => p.toLowerCase() === id)) return 0;
    if (id.length > 8 && !id.endsWith(BLE_SIG_BASE)) return 1;
    return -1;
}

async function nativeClient(): Promise<NiimbotAbstractClient> {
    const [lib, { BleClient }] = await Promise.all([import('@mmote/niimbluelib'), import('@capacitor-community/bluetooth-le')]);

    class NiimbotCapacitorClient extends lib.NiimbotAbstractClient {
        private deviceId: string | undefined = undefined;
        private serviceUuid: string | undefined = undefined;
        private charUuid: string | undefined = undefined;

        async connect(): Promise<ConnectionInfo> {
            await this.disconnect();
            noteAppLockExcuse();
            await BleClient.initialize({ androidNeverForLocation: true });
            noteAppLockExcuse();
            const device = await BleClient.requestDevice({ optionalServices: [...NIIMBOT_BLE_SERVICES] });
            const deviceId = device.deviceId;
            await BleClient.connect(deviceId, () => {
                if (this.deviceId !== deviceId) return;
                this.deviceId = undefined;
                this.serviceUuid = undefined;
                this.charUuid = undefined;
                this.emit('disconnect', new lib.DisconnectEvent());
            });
            this.deviceId = deviceId;
            const services = await BleClient.getServices(deviceId);
            let found: { service: string; characteristic: string } | undefined;
            const preferred = NIIMBOT_BLE_SERVICES;
            const ranked = services.filter((s) => niimbotServiceRank(s.uuid, preferred) >= 0)
                .sort((a, b) => niimbotServiceRank(a.uuid, preferred) - niimbotServiceRank(b.uuid, preferred));
            for (const service of ranked) {
                const c = service.characteristics.find((ch) => ch.properties.notify && ch.properties.writeWithoutResponse);
                if (c) {
                    found = { service: service.uuid, characteristic: c.uuid };
                    break;
                }
            }
            if (!found) {
                await this.disconnect();
                throw new Error('Suitable device characteristic not found');
            }
            await BleClient.startNotifications(deviceId, found.service, found.characteristic, (value: DataView) => {
                this.processRawPacket(value);
            });
            this.serviceUuid = found.service;
            this.charUuid = found.characteristic;
            await this.negotiateAndGetPrinterInfo(() => { this.disconnect(); });
            const result: ConnectionInfo = {
                deviceName: device.name,
                result: this.printerInfo.connectResult ?? lib.ConnectResult.FirmwareErrors
            };
            this.emit('connect', new lib.ConnectEvent(result));
            return result;
        }

        isConnected(): boolean {
            return this.deviceId !== undefined && this.charUuid !== undefined;
        }

        async disconnect(): Promise<void> {
            this.stopHeartbeat();
            await this.waitPacketExchangesFinish();
            const deviceId = this.deviceId;
            this.deviceId = undefined;
            this.serviceUuid = undefined;
            this.charUuid = undefined;
            if (deviceId) await BleClient.disconnect(deviceId).catch(() => {});
        }

        async sendRaw(data: Uint8Array, force?: boolean): Promise<void> {
            const send = async () => {
                if (!this.deviceId || !this.serviceUuid || !this.charUuid) throw new Error('Channel is closed');
                await lib.Utils.sleep(this.packetIntervalMs);
                await BleClient.writeWithoutResponse(this.deviceId, this.serviceUuid, this.charUuid, new DataView(data.buffer, data.byteOffset, data.byteLength));
                this.emit('rawpacketsent', new lib.RawPacketSentEvent(data));
            };
            if (force) await send();
            else await this.mutex.runExclusive(send);
        }

        getType(): string {
            return 'capacitor-ble';
        }
    }

    return new NiimbotCapacitorClient();
}

async function webClient(): Promise<NiimbotAbstractClient> {
    const lib = await import('@mmote/niimbluelib');
    return new lib.NiimbotBluetoothClient();
}

export async function createNiimbotClient(): Promise<NiimbotAbstractClient | null> {
    const support = labelPrinterSupport();
    if (support === 'native') return nativeClient();
    if (support === 'web') return webClient();
    return null;
}
