import type { ConnectionInfo, NiimbotAbstractClient } from '@mmote/niimbluelib';
import { isNativeAndroid } from './native';
import { endAppLockExcuse, noteAppLockExcuse } from '../services/app-lock-state';
import { quietly } from '../core/quiet';

export type LabelPrinterSupport = 'native' | 'web' | 'none';

export function labelPrinterSupport(): LabelPrinterSupport {
    if (isNativeAndroid()) return 'native';
    try {
        const bt = (window.navigator as { bluetooth?: { requestDevice?: unknown } }).bluetooth;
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

export const NIIMBOT_ROW_COMMANDS: readonly number[] = [0x83, 0x84, 0x85, 0x8a, 0x8d];
export const NIIMBOT_PACK_MAX_BYTES = 240;
export const NIIMBOT_PACK_MIN_BYTES = 64;
export const NIIMBOT_LINK_IDLE_MS = 20_000;

export function niimbotRowFrame(data: Uint8Array): boolean {
    const n = data ? data.length : 0;
    return n >= 7 && data[0] === 0x55 && data[1] === 0x55 && data[n - 2] === 0xaa && data[n - 1] === 0xaa && NIIMBOT_ROW_COMMANDS.includes(data[2] ?? -1);
}

export function niimbotPackLimit(mtu: number): number {
    const payload = Math.floor(Number(mtu)) - 3;
    if (!Number.isFinite(payload) || payload < NIIMBOT_PACK_MIN_BYTES) return 0;
    return Math.min(payload, NIIMBOT_PACK_MAX_BYTES);
}

export class NiimbotRowPacker {
    private frames: Uint8Array[] = [];
    private size = 0;
    limit: number;

    constructor(limit: number) {
        this.limit = limit;
    }

    add(frame: Uint8Array): Uint8Array | null {
        let full: Uint8Array | null = null;
        if (this.size > 0 && this.size + frame.length > this.limit) full = this.flush();
        this.frames.push(frame);
        this.size += frame.length;
        return full;
    }

    flush(): Uint8Array | null {
        if (!this.size) return null;
        const out = new Uint8Array(this.size);
        let at = 0;
        for (const f of this.frames) {
            out.set(f, at);
            at += f.length;
        }
        this.clear();
        return out;
    }

    clear(): void {
        this.frames = [];
        this.size = 0;
    }

    pending(): number {
        return this.size;
    }
}

export interface NiimbotFastLink {
    rowPackLimit(): number;
    setRowPacking(on: boolean): void;
    rowPacking(): boolean;
    linkBusy(): void;
}

export function niimbotFastLink(client: unknown): NiimbotFastLink | null {
    const c = client as Partial<NiimbotFastLink> | null;
    return c && typeof c.rowPackLimit === 'function' && typeof c.setRowPacking === 'function' && typeof c.rowPacking === 'function' && typeof c.linkBusy === 'function'
        ? (c as NiimbotFastLink)
        : null;
}

async function nativeClient(): Promise<NiimbotAbstractClient> {
    const [lib, ble] = await Promise.all([import('@mmote/niimbluelib'), import('@capacitor-community/bluetooth-le')]);
    const { BleClient, ConnectionPriority } = ble;

    class NiimbotCapacitorClient extends lib.NiimbotAbstractClient implements NiimbotFastLink {
        private deviceId: string | undefined = undefined;
        private serviceUuid: string | undefined = undefined;
        private charUuid: string | undefined = undefined;
        private packLimit = 0;
        private packOn = false;
        private packer = new NiimbotRowPacker(0);
        private linkHigh = false;
        private idleTimer: ReturnType<typeof setTimeout> | undefined = undefined;

        async connect(): Promise<ConnectionInfo> {
            await this.disconnect();
            let excuse = noteAppLockExcuse();
            let device: Awaited<ReturnType<typeof BleClient.requestDevice>>;
            try {
                await BleClient.initialize({ androidNeverForLocation: true });
                if (await BleClient.isEnabled().catch(() => true) === false) throw new Error('Bluetooth is disabled');
                excuse = noteAppLockExcuse();
                device = await BleClient.requestDevice({ optionalServices: [...NIIMBOT_BLE_SERVICES] });
                const deviceId = device.deviceId;
                await BleClient.connect(deviceId, () => {
                    if (this.deviceId !== deviceId) return;
                    this.resetLink();
                    this.emit('disconnect', new lib.DisconnectEvent());
                });
            } finally {
                endAppLockExcuse(excuse);
            }
            const deviceId = device.deviceId;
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
            const mtu = await BleClient.getMtu(deviceId).catch(() => 0);
            if (this.deviceId !== deviceId) throw new Error('Channel is closed');
            this.packLimit = niimbotPackLimit(mtu);
            this.packer = new NiimbotRowPacker(this.packLimit);
            this.linkBusy();
            await BleClient.startNotifications(deviceId, found.service, found.characteristic, (value: DataView) => {
                this.processRawPacket(value);
            });
            this.serviceUuid = found.service;
            this.charUuid = found.characteristic;
            await this.negotiateAndGetPrinterInfo(() => { this.disconnect(); });
            const result: ConnectionInfo = {
                ...(device.name === undefined ? {} : { deviceName: device.name }),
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
            this.resetLink();
            if (deviceId) await BleClient.disconnect(deviceId).catch(quietly('niimbot-transport'));
        }

        private resetLink() {
            this.deviceId = undefined;
            this.serviceUuid = undefined;
            this.charUuid = undefined;
            this.packer.clear();
            this.linkHigh = false;
            if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
            this.idleTimer = undefined;
        }

        rowPackLimit(): number {
            return this.packLimit;
        }

        setRowPacking(on: boolean): void {
            this.packOn = !!on;
        }

        rowPacking(): boolean {
            return this.packOn && this.packLimit > 0;
        }

        linkBusy(): void {
            const deviceId = this.deviceId;
            if (!deviceId) return;
            if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
            this.idleTimer = setTimeout(() => {
                this.idleTimer = undefined;
                if (this.deviceId !== deviceId || !this.linkHigh) return;
                this.linkHigh = false;
                BleClient.requestConnectionPriority(deviceId, ConnectionPriority.CONNECTION_PRIORITY_BALANCED).catch(quietly('niimbot-transport'));
            }, NIIMBOT_LINK_IDLE_MS);
            if (this.linkHigh) return;
            this.linkHigh = true;
            BleClient.requestConnectionPriority(deviceId, ConnectionPriority.CONNECTION_PRIORITY_HIGH).catch(() => {
                if (this.deviceId === deviceId) this.linkHigh = false;
            });
        }

        private async write(bytes: Uint8Array): Promise<void> {
            if (!this.deviceId || !this.serviceUuid || !this.charUuid) throw new Error('Channel is closed');
            await lib.Utils.sleep(this.packetIntervalMs);
            if (!this.deviceId || !this.serviceUuid || !this.charUuid) throw new Error('Channel is closed');
            await BleClient.writeWithoutResponse(this.deviceId, this.serviceUuid, this.charUuid, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        }

        async sendRaw(data: Uint8Array, force?: boolean): Promise<void> {
            const send = async () => {
                if (!this.deviceId || !this.serviceUuid || !this.charUuid) throw new Error('Channel is closed');
                try {
                    if (this.rowPacking() && niimbotRowFrame(data)) {
                        const full = this.packer.add(data);
                        if (full) await this.write(full);
                    } else {
                        const pending = this.packer.flush();
                        if (pending) await this.write(pending);
                        await this.write(data);
                    }
                } catch (e) {
                    this.packer.clear();
                    throw e;
                }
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
