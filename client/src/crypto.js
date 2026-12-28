
import sodium from 'libsodium-wrappers-sumo';

const b64 = () => sodium.base64_variants.URLSAFE_NO_PADDING;

const encode = value => sodium.to_base64(value, b64());
const decode = value => sodium.from_base64(value, b64());

async function ready() {
  await sodium.ready;
}

export async function createIdentity() {
  await ready();

  // Tạo cặp khóa X25519 dùng mã hóa
  const box = sodium.crypto_box_keypair();

  // Tạo cặp khóa Ed25519 dùng ký số
  const sign = sodium.crypto_sign_keypair();

  const identity = {
    boxPublicKey: encode(box.publicKey),
    boxSecretKey: encode(box.privateKey),
    signPublicKey: encode(sign.publicKey),
    signSecretKey: encode(sign.privateKey),
  };

  // Tạo Recovery Key ngẫu nhiên 256 bit
  const recoveryKey = encode(sodium.randombytes_buf(32));

  // Salt Argon2id: 16 bytes
  const salt = sodium.randombytes_buf(16);

  // Nonce secretbox: 24 bytes
  const nonce = sodium.randombytes_buf(24);

  // Dẫn xuất khóa mã hóa từ Recovery Key
  const derived = sodium.crypto_pwhash(
    32,
    recoveryKey,
    salt,
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID13
  );

  // Đóng gói private keys
  const privateBundle = sodium.from_string(
    JSON.stringify({
      boxSecretKey: identity.boxSecretKey,
      signSecretKey: identity.signSecretKey,
    })
  );

  // Mã hóa private keys bằng khóa dẫn xuất
  const encryptedPrivateBundle = sodium.crypto_secretbox_easy(
    privateBundle,
    nonce,
    derived
  );

  // Xóa khóa dẫn xuất khỏi bộ nhớ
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

  if (!record || !recoveryKey?.trim()) {
    throw new Error('Vui lòng nhập Recovery Key.');
  }

  let derived;

  try {
    derived = sodium.crypto_pwhash(
      32,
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

    const privateKeys = JSON.parse(sodium.to_string(plain));

    return {
      boxPublicKey: record.box_public_key,
      boxSecretKey: privateKeys.boxSecretKey,
      signPublicKey: record.sign_public_key,
      signSecretKey: privateKeys.signSecretKey,
    };
  } catch {
    throw new Error(
      'Recovery Key không đúng hoặc dữ liệu khóa bị lỗi.'
    );
  } finally {
    if (derived) sodium.memzero(derived);
  }
}

export async function encryptForRecipients(
  plaintext,
  senderId,
  receiverId,
  identity,
  recipientPublicKey
) {
  await ready();

  const bytes = sodium.from_string(plaintext);

  // Mã hóa cho người gửi
  const senderBox = encode(
    sodium.crypto_box_seal(
      bytes,
      decode(identity.boxPublicKey)
    )
  );

  // Mã hóa cho người nhận
  const recipientBox = encode(
    sodium.crypto_box_seal(
      bytes,
      decode(recipientPublicKey)
    )
  );

  // Ký nội dung mã hóa
  const signedText = sodium.from_string(
    `${senderId}|${receiverId}|${senderBox}|${recipientBox}`
  );

  const signature = encode(
    sodium.crypto_sign_detached(
      signedText,
      decode(identity.signSecretKey)
    )
  );

  return JSON.stringify({
    v: 1,
    sender_box: senderBox,
    recipient_box: recipientBox,
    signature,
  });
}

export async function decryptForUser(
  envelopeText,
  message,
  identity,
  senderSignPublicKey
) {
  await ready();

  try {
    const envelope = JSON.parse(envelopeText);

    if (envelope.v !== 1) {
      throw new Error('Phiên bản tin nhắn không được hỗ trợ.');
    }

    const signedText = sodium.from_string(
      `${message.sender_id}|${message.receiver_id}|${envelope.sender_box}|${envelope.recipient_box}`
    );

    // Xác minh chữ ký
    const valid = sodium.crypto_sign_verify_detached(
      decode(envelope.signature),
      signedText,
      decode(senderSignPublicKey)
    );

    if (!valid) {
      throw new Error('Chữ ký tin nhắn không hợp lệ.');
    }

    // Chọn bản mã dành cho người gửi hoặc người nhận
    const ownMessage =
      message.sender_id === message.current_user_id;

    const ciphertext = decode(
      ownMessage
        ? envelope.sender_box
        : envelope.recipient_box
    );

    // Giải mã
    const plain = sodium.crypto_box_seal_open(
      ciphertext,
      decode(identity.boxPublicKey),
      decode(identity.boxSecretKey)
    );

    return sodium.to_string(plain);
  } catch (error) {
    throw new Error(
      error?.message || 'Không thể giải mã tin nhắn.'
    );
  }
}
