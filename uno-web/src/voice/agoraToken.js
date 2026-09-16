import { deflate } from 'pako';
import CryptoJS from 'crypto-js';

export const AGORA_APP_ID = 'eca58904c9f740f895ba46040cdf8cff';
export const AGORA_APP_CERTIFICATE = 'b45a6ce90a9c4cc4a0697cac6a4b71f7';

class ByteBuf {
  constructor() {
    this.buffer = new Uint8Array(1024);
    this.view = new DataView(this.buffer.buffer);
    this.position = 0;
  }

  ensureCapacity(extra) {
    if (this.position + extra > this.buffer.length) {
      let newCap = this.buffer.length * 2;
      while (newCap < this.position + extra) newCap *= 2;
      const next = new Uint8Array(newCap);
      next.set(this.buffer.subarray(0, this.position));
      this.buffer = next;
      this.view = new DataView(this.buffer.buffer);
    }
  }

  putUint16(v) {
    this.ensureCapacity(2);
    this.view.setUint16(this.position, v, true);
    this.position += 2;
    return this;
  }

  putUint32(v) {
    this.ensureCapacity(4);
    this.view.setUint32(this.position, v, true);
    this.position += 4;
    return this;
  }

  putBytes(bytes) {
    this.putUint16(bytes.length);
    this.ensureCapacity(bytes.length);
    this.buffer.set(bytes, this.position);
    this.position += bytes.length;
    return this;
  }

  putString(str) {
    const encoder = new TextEncoder();
    return this.putBytes(encoder.encode(str));
  }

  putTreeMapUInt32(map) {
    if (!map) {
      this.putUint16(0);
      return this;
    }
    const keys = Object.keys(map).sort((a, b) => Number(a) - Number(b));
    this.putUint16(keys.length);
    for (const k of keys) {
      this.putUint16(Number(k));
      this.putUint32(Number(map[k]));
    }
    return this;
  }

  pack() {
    return this.buffer.subarray(0, this.position);
  }
}

function encodeHMac(keyBytes, msgBytes) {
  const keyWA = CryptoJS.lib.WordArray.create(keyBytes);
  const msgWA = CryptoJS.lib.WordArray.create(msgBytes);
  const hash = CryptoJS.HmacSHA256(msgWA, keyWA);
  const sigBytes = hash.sigBytes;
  const words = hash.words;
  const u8 = new Uint8Array(sigBytes);
  for (let i = 0; i < sigBytes; i++) {
    u8[i] = (words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
  }
  return u8;
}

/**
 * Builds an official Agora AccessToken2 (Token007) for RTC Voice Calling.
 * Fully compatible with Agora Web SDK 4.x.
 */
export function generateRtcToken(
  appId = AGORA_APP_ID,
  appCertificate = AGORA_APP_CERTIFICATE,
  channelName,
  uid,
  expireSeconds = 86400
) {
  const issueTs = Math.floor(Date.now() / 1000);
  const expire = expireSeconds;
  const salt = Math.floor(Math.random() * 99999999) + 1;

  // 1. Calculate signing key
  const b1 = new ByteBuf().putUint32(issueTs).pack();
  const certUtf8 = new TextEncoder().encode(appCertificate);
  let signing = encodeHMac(b1, certUtf8);

  const b2 = new ByteBuf().putUint32(salt).pack();
  signing = encodeHMac(b2, signing);

  // 2. Pack RTC service (service_type = 1)
  const sBuf = new ByteBuf();
  sBuf.putUint16(1); // service_type RTC = 1
  sBuf.putTreeMapUInt32({
    1: expireSeconds, // kPrivilegeJoinChannel
    2: expireSeconds, // kPrivilegePublishAudioStream
    3: expireSeconds, // kPrivilegePublishVideoStream
    4: expireSeconds, // kPrivilegePublishDataStream
  });
  sBuf.putString(channelName);
  sBuf.putString(uid === 0 ? '' : String(uid));
  const servicePack = sBuf.pack();

  // 3. Pack signing info
  const infoBuf = new ByteBuf();
  infoBuf.putString(appId);
  infoBuf.putUint32(issueTs);
  infoBuf.putUint32(expire);
  infoBuf.putUint32(salt);
  infoBuf.putUint16(1); // services.length = 1
  const infoHeader = infoBuf.pack();

  const signingInfo = new Uint8Array(infoHeader.length + servicePack.length);
  signingInfo.set(infoHeader, 0);
  signingInfo.set(servicePack, infoHeader.length);

  // 4. Calculate signature
  const signature = encodeHMac(signing, signingInfo);

  // 5. Pack content = [putBytes(signature), signingInfo]
  const sigBuf = new ByteBuf();
  sigBuf.putBytes(signature);
  const sigBytes = sigBuf.pack();

  const content = new Uint8Array(sigBytes.length + signingInfo.length);
  content.set(sigBytes, 0);
  content.set(signingInfo, sigBytes.length);

  // 6. Deflate
  const compressed = deflate(content);

  // 7. Base64 encode
  let binary = '';
  for (let i = 0; i < compressed.length; i++) {
    binary += String.fromCharCode(compressed[i]);
  }
  const b64 = btoa(binary);
  return '007' + b64;
}
