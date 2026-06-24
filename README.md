# case-law-scraper

Este es un scraper en TypeScript desarrollado para extraer jurisprudencia del sitio web oficial de Perú (`https://jurisprudencia.pj.gob.pe/...`). 

Funciona haciendo peticiones HTTP directas con Axios (sin usar navegadores pesados tipo Puppeteer o Playwright) y parseando el HTML con Cheerio.

## Requisitos
* **VPN de Perú**: La web bloquea accesos fuera de Perú.
* Node.js v18 o superior.

## Configuración y Ejecución

Instalar dependencias:
```bash
npm install
```

Ejecutar el scraper:
```bash
npm run scrape
```

Los metadatos se guardarán en `./output/metadata.json` y los PDFs descargados en la carpeta `./downloads/`.
