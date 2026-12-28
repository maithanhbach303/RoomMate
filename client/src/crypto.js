import sodium from 'libsodium-wrappers';

const b64 = () => sodium.base64_variants.URLSAFE_NO_PADDING;
const encode = value => sodium.to_base64(value, b64());
const decode = value => sodium.from_base64(value, b64());

async function ready() { await sodium.ready; }

export async function createIdentity() {
  await ready();
  const box = sodium.crypto_box_keypair();
  const sign = sodium.crypto_sign_keypair();
  const identity = {
    boxPublicKey: encode(box.publicKey),
    boxSecretKey: encode(box.privateKey),
    signPublicKey: encode(sign.publicKey),
    signSecretKey: encode(sign.privateKey),
  };
  const recoveryKey = encode(sodium.randombytes_buf(32));
  const salt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
  const derived = sodium.crypto_pwhash(
    sodium.crypto_secretbox_KEYBYTES,
    recoveryKey,
    salt,
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID13
  );
  const privateBundle = sodium.from_string(JSON.stringify({
    boxSecretKey: identity.boxSecretKey,
    signSecretKey: identity.signSecretKey,
  }));
  const encryptedPrivateBundle = sodium.crypto_secretbox_easy(privateBundle, nonce, derived);
  sodium.memzero(derived);
  return {
    identity,
    recoveryKey,
    record: {
      box_public_key: identity.boxPublicKey,
      sign_public_key: identity.signPublicKey,
      encrypted_private_bundle: encode(encryptedPrivateBundle),
      recovery_salt: encode(salt),
      recovery_nonce: encode(nonce),
      key_version: 1,
    },
  };
}

export async function restoreIdentity(record, recoveryKey) {
  await ready();
  if (!record || !recoveryKey?.trim()) throw new Error('Vui lòng nhập Recovery Key.');
  try {
    const derived = sodium.crypto_pwhash(
      sodium.crypto_secretbox_KEYBYTES,
      recoveryKey.trim(),
      decode(record.recovery_salt),
      sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
      sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
      sodium.crypto_pwhash_ALG_ARGON2ID13
    );
    const plain = sodium.crypto_secretbox_open_easy(
      decode(record.encrypted_private_bundle),
      decode(record.recovery_nonce),
      derived
    );
    sodium.memzero(derived);
    const privateKeys = JSON.parse(sodium.to_string(plain));
    return {
      boxPublicKey: record.box_public_key,
      boxSecretKey: privateKeys.boxSecretKey,
      signPublicKey: record.sign_public_key,
      signSecretKey: privateKeys.signSecretKey,
    };
  } catch {
    throw new Error('Recovery Key không đúng hoặc dữ liệu khóa bị lỗi.');
  }
}

export async function encryptForRecipients(plaintext, senderId, receiverId, identity, recipientPublicKey) {
  await ready();
  const bytes = sodium.from_string(plaintext);
  const senderBox = encode(sodium.crypto_box_seal(bytes, decode(identity.boxPublicKey)));
  const recipientBox = encode(sodium.crypto_box_seal(bytes, decode(recipientPublicKey)));
  const signedText = sodium.from_string(`${senderId}|${receiverId}|${senderBox}|${recipientBox}`);
  const signature = encode(sodium.crypto_sign_detached(signedText, decode(identity.signSecretKey)));
  return JSON.stringify({ v: 1, sender_box: senderBox, recipient_box: recipientBox, signature });
}

export async function decryptForUser(envelopeText, message, identity, senderSignPublicKey) {
  await ready();
  try {
    const envelope = JSON.parse(envelopeText);
    if (envelope.v !== 1) throw new Error('Phiên bản tin nhắn không được hỗ trợ.');
    const signedText = sodium.from_string(`${message.sender_id}|${message.receiver_id}|${envelope.sender_box}|${envelope.recipient_box}`);
    const valid = sodium.crypto_sign_verify_detached(decode(envelope.signature), signedText, decode(senderSignPublicKey));
    if (!valid) throw new Error('Chữ ký tin nhắn không hợp lệ.');
    const ownMessage = message.sender_id === message.current_user_id;
    const ciphertext = decode(ownMessage ? envelope.sender_box : envelope.recipient_box);
    const plain = sodium.crypto_box_seal_open(ciphertext, decode(identity.boxPublicKey), decode(identity.boxSecretKey));
    return sodium.to_string(plain);
  } catch (error) {
    throw new Error(error?.message || 'Không thể giải mã tin nhắn.');
  }
}
