import { BASE_CHAIN_ID, BASE_RPC } from '@noren/core';
import { readDeployment } from '@noren/core/node';
import { createMerchantServer } from './server.ts';
const rpcUrl = process.env.NOREN_RPC_URL ?? BASE_RPC;
const chainId = Number(process.env.NOREN_CHAIN_ID ?? BASE_CHAIN_ID);
const deployment = await readDeployment(chainId);
const server = createMerchantServer({ deployment, rpcUrl, merchantKey: process.env.NOREN_MERCHANT_KEY as any, merchantToken: process.env.NOREN_MERCHANT_TOKEN, refundToken: process.env.NOREN_REFUND_TOKEN, dataFile: process.env.NOREN_DATA_FILE ?? 'data/invoices.json' });
server.listen(Number(process.env.PORT ?? 8787), '127.0.0.1', () => console.log('Noren merchant server ready'));
