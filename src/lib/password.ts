import { hash, verify, type Options } from "@node-rs/argon2";

const options: Options = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
  outputLen: 32,
  algorithm: 2,
};

export function hashPassword(password: string) {
  return hash(password, options);
}

export function verifyPassword({
  password,
  hash: hashed,
}: {
  password: string;
  hash: string;
}) {
  return verify(hashed, password, options);
}
