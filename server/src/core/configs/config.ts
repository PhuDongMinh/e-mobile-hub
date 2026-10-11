import dotenv from 'dotenv';

dotenv.config({ path: '.env.dev' });

export const config = {
  rootAdmin: {
  	account: process.env.ROOT_ADMIN_ACCOUNT,
  	password: process.env.ROOT_ADMIN_PASSWORD
	}
};

export type AppConfig = typeof config;