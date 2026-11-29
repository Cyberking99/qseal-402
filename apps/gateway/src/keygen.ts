import { generateMlDsa65KeyPair, ML_DSA_65_SIZES } from "@qseal/core";

const kp = generateMlDsa65KeyPair();

console.log("\nGenerated NIST FIPS 204 ML-DSA-65 Provider Keypair:");
console.log(`  Public Key Size : ${ML_DSA_65_SIZES.publicKeyBytes} bytes`);
console.log(`  Secret Key Size : ${ML_DSA_65_SIZES.secretKeyBytes} bytes`);
console.log(`  Signature Size  : ${ML_DSA_65_SIZES.signatureBytes} bytes`);
console.log(`\nAdd to project/.env:`);
console.log(`PROVIDER_PQ_SEED=${kp.seedHex}`);
console.log(`PROVIDER_PQ_KEY_HASH=${kp.pubKeyHash}\n`);
