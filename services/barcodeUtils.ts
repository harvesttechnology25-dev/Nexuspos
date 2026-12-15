import { Product } from '../types';

/**
 * Clean raw barcode string from hardware scanners or keyboard inputs.
 * Strips AIM symbology identifiers (e.g. ]C1, ]E0), control characters, and wrapping quotes.
 */
export const cleanBarcode = (raw: string): string => {
  if (!raw) return '';
  let cleaned = raw.trim();

  // Strip non-printable ASCII control characters
  cleaned = cleaned.replace(/[\x00-\x1F\x7F]/g, '');

  // Strip AIM Symbology Identifiers commonly sent by 2D/1D scanners (e.g. ]C1, ]E0, ]e0, ]d2, ]Q1, ]I0, ]A0)
  cleaned = cleaned.replace(/^\][a-zA-Z0-9]{2}/, '');

  // Strip leading/trailing quotation marks if scanner wrapper added them
  cleaned = cleaned.replace(/^["']|["']$/g, '');

  return cleaned.trim();
};

/**
 * Normalize a barcode for flexible comparison by removing spaces, hyphens, and converting to lowercase.
 */
export const normalizeBarcode = (code: string): string => {
  if (!code) return '';
  return cleanBarcode(code)
    .toLowerCase()
    .replace(/[\s\-_./\\]+/g, '');
};

/**
 * Checks if a scanned barcode matches a product SKU or batch code,
 * accounting for UPC-A (12-digit) / EAN-13 (13-digit) leading zeros,
 * check digit variations, formatting differences (spaces, hyphens),
 * and SKU prefixes (e.g. "SKU-616110001234" vs "616110001234").
 */
export const isBarcodeMatch = (scannedRaw: string, targetRaw: string): boolean => {
  if (!scannedRaw || !targetRaw) return false;

  const scannedClean = cleanBarcode(scannedRaw);
  const targetClean = cleanBarcode(targetRaw);

  // 1. Direct match (case-insensitive)
  if (scannedClean.toLowerCase() === targetClean.toLowerCase()) return true;

  const sNorm = normalizeBarcode(scannedClean);
  const tNorm = normalizeBarcode(targetClean);

  if (!sNorm || !tNorm) return false;

  // 2. Normalized match without spaces / hyphens
  if (sNorm === tNorm) return true;

  // 3. Match with leading zeroes stripped (e.g. "007123" vs "7123")
  const sNoLeadingZeros = sNorm.replace(/^0+/, '');
  const tNoLeadingZeros = tNorm.replace(/^0+/, '');
  if (sNoLeadingZeros && tNoLeadingZeros && sNoLeadingZeros === tNoLeadingZeros) {
    return true;
  }

  // 4. UPC-A (12-digit) to EAN-13 (13-digit) conversion
  // UPC-A in EAN-13 has a leading 0 (e.g., '0' + 12 digits)
  if (sNorm.length === 12 && tNorm.length === 13 && tNorm === '0' + sNorm) return true;
  if (tNorm.length === 12 && sNorm.length === 13 && sNorm === '0' + tNorm) return true;

  // 5. Check-digit tolerance (e.g., 13-digit scanner vs 12-digit without check digit or vice versa)
  if (sNorm.length >= 7 && tNorm.length >= 7) {
    // If one is 13 digits and other is 12, check if first 12 match
    if (sNorm.length === 13 && tNorm.length === 12 && sNorm.startsWith(tNorm)) return true;
    if (tNorm.length === 13 && sNorm.length === 12 && tNorm.startsWith(sNorm)) return true;
    // 8-digit EAN-8 vs 7-digit
    if (sNorm.length === 8 && tNorm.length === 7 && sNorm.startsWith(tNorm)) return true;
    if (tNorm.length === 8 && sNorm.length === 7 && tNorm.startsWith(sNorm)) return true;
  }

  // 6. Prefix / Suffix match for SKU tags (e.g. Target is "SKU-616110001234" and scanned is "616110001234")
  if (tNorm.includes(sNorm) && sNorm.length >= 4) return true;
  if (sNorm.includes(tNorm) && tNorm.length >= 4) return true;

  return false;
};

// Memory cache for barcode indexing
let cachedProductsRef: Product[] | null = null;
let cachedBarcodeIndex: Map<string, Product> | null = null;

/**
 * Builds a comprehensive lookup Map for O(1) instant barcode matching.
 */
export const buildBarcodeIndex = (products: Product[]): Map<string, Product> => {
  const index = new Map<string, Product>();

  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    
    // Index by exact ID & normalized ID
    if (p.id) {
      const idClean = cleanBarcode(p.id).toLowerCase();
      const idNorm = normalizeBarcode(p.id);
      if (idClean) index.set(idClean, p);
      if (idNorm) index.set(idNorm, p);
    }

    // Index by SKU (and any aliases)
    if (p.sku) {
      const rawSku = p.sku.trim();
      const skuClean = cleanBarcode(rawSku).toLowerCase();
      const skuNorm = normalizeBarcode(rawSku);
      if (skuClean) index.set(skuClean, p);
      if (skuNorm) index.set(skuNorm, p);

      // Strip common SKU prefixes (e.g. "SKU-6161100012345" -> "6161100012345")
      const prefixStripped = skuNorm.replace(/^(sku|prd|prod|item|bar|barcode|code|no)[\s\-_:]*/i, '');
      if (prefixStripped && prefixStripped.length >= 3) {
        index.set(prefixStripped, p);
      }

      // Extract pure digits if 4+ digits exist
      const onlyDigits = skuNorm.replace(/\D/g, '');
      if (onlyDigits && onlyDigits.length >= 4) {
        index.set(onlyDigits, p);
      }

      // Stripped leading zeroes (e.g. 007123 -> 7123)
      const skuNoZero = skuNorm.replace(/^0+/, '');
      if (skuNoZero && skuNoZero !== skuNorm && skuNoZero.length >= 2) {
        index.set(skuNoZero, p);
      }

      // UPC-A (12-digit) <-> EAN-13 (13-digit) aliases
      if (skuNorm.length === 12) {
        index.set('0' + skuNorm, p);
      } else if (skuNorm.length === 13 && skuNorm.startsWith('0')) {
        index.set(skuNorm.substring(1), p);
      }

      // 12-digit without check digit for 13-digit EAN
      if (skuNorm.length === 13) {
        index.set(skuNorm.substring(0, 12), p);
      }
      // 7-digit without check digit for 8-digit EAN
      if (skuNorm.length === 8) {
        index.set(skuNorm.substring(0, 7), p);
      }
      // 14-digit GTIN without leading zero
      if (skuNorm.length === 14 && skuNorm.startsWith('0')) {
        index.set(skuNorm.substring(1), p);
        index.set(skuNorm.substring(1, 13), p);
      }
    }

    // Index by Batches
    if (p.batches && p.batches.length > 0) {
      for (let j = 0; j < p.batches.length; j++) {
        const b = p.batches[j];
        if (b.batchNumber) {
          const bClean = cleanBarcode(b.batchNumber).toLowerCase();
          const bNorm = normalizeBarcode(b.batchNumber);
          if (bClean && !index.has(bClean)) index.set(bClean, p);
          if (bNorm && !index.has(bNorm)) index.set(bNorm, p);
        }
      }
    }

    // Index if product name contains a distinct barcode number sequence (e.g. "Azam 6161100012345")
    if (p.name) {
      const nameDigits = p.name.match(/\b\d{6,14}\b/g);
      if (nameDigits) {
        nameDigits.forEach(d => {
          if (!index.has(d)) index.set(d, p);
        });
      }
    }
  }

  return index;
};

/**
 * High-speed barcode lookup using O(1) index with fallback to full pattern analysis.
 */
export const findProductByBarcode = (products: Product[], scannedRaw: string, customIndex?: Map<string, Product>): Product | undefined => {
  if (!scannedRaw || !products || products.length === 0) return undefined;
  const cleaned = cleanBarcode(scannedRaw);
  if (!cleaned) return undefined;

  // 1. Check custom index or cached index
  let index = customIndex;
  if (!index) {
    if (cachedProductsRef !== products || !cachedBarcodeIndex) {
      cachedProductsRef = products;
      cachedBarcodeIndex = buildBarcodeIndex(products);
    }
    index = cachedBarcodeIndex;
  }

  const cleanLower = cleaned.toLowerCase();
  const norm = normalizeBarcode(cleaned);

  // O(1) direct hits
  let hit = index.get(cleanLower) || index.get(norm);
  if (hit) return hit;

  // Zero-stripped check
  const noZero = norm.replace(/^0+/, '');
  if (noZero) {
    hit = index.get(noZero);
    if (hit) return hit;
  }

  // UPC-A / EAN-13 alias check
  if (norm.length === 12) {
    hit = index.get('0' + norm);
    if (hit) return hit;
  } else if (norm.length === 13 && norm.startsWith('0')) {
    hit = index.get(norm.substring(1));
    if (hit) return hit;
  }

  // 2. Fallback full scan (for partial/prefix SKU match if not in direct index)
  const fallbackDirect = products.find(p => {
    if (p.sku && isBarcodeMatch(cleaned, p.sku)) return true;
    if (p.id && isBarcodeMatch(cleaned, p.id)) return true;
    return false;
  });
  if (fallbackDirect) return fallbackDirect;

  const fallbackBatch = products.find(p => {
    if (p.batches && p.batches.length > 0) {
      return p.batches.some(b => b.batchNumber && isBarcodeMatch(cleaned, b.batchNumber));
    }
    return false;
  });
  if (fallbackBatch) return fallbackBatch;

  return undefined;
};

export const playBarcodeBeep = (type: 'SUCCESS' | 'ERROR' | 'SCAN' = 'SUCCESS') => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();

    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    if (type === 'SUCCESS' || type === 'SCAN') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1500, ctx.currentTime);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.085);
    } else if (type === 'ERROR') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, ctx.currentTime);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    }
  } catch {
    // Ignore audio autoplay restrictions safely
  }
};

