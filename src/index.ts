import * as path from 'path';
import { Scraper } from './scraper';
import { ScraperConfig } from './types';

async function main() {
  console.log('=== Starting Jurisprudencia Scraper ===');

  const config: ScraperConfig = {
    baseUrl: 'https://jurisprudencia.pj.gob.pe/jurisprudenciaweb/faces/page/resultado.xhtml',
    outputDir: path.join(__dirname, '..', 'output'),
    downloadsDir: path.join(__dirname, '..', 'downloads'),
    maxPages: 3,
    requestDelayMs: 2000,
    maxRetries: 5,
  };

  const scraper = new Scraper(config);

  try {
    await scraper.run();
    console.log('=== Scraper execution completed successfully. ===');
  } catch (error: any) {
    console.error('=== Scraper terminated with critical error ===');
    console.error(error);
    process.exit(1);
  }
}

main();
