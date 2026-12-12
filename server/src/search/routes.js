import express from 'express';
import config from '../../../config/index.js';
import logger from '../utils/logger.js';
import { searchWines } from './engine.js';

const MAX_QUERY_LENGTH = 200;

const toList = (value) =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

const toYear = (value) => {
  const year = Number.parseInt(value, 10);
  return Number.isFinite(year) ? year : undefined;
};

/**
 * GET /search?q=…&wineTypes=RED&wineFamilies=3&minYear=2010&favorites=true…
 * returns { wineIds, approximate, related: [{ wineId, score | null, reason }],
 * detected: [{ key, label, wordIndexes }], semantic: 'on' | 'off' | 'error' }.
 */
function searchRoutes(db, semanticSearch) {
  const router = express.Router();
  router.get(config.ROUTES.SEARCH, async (req, res) => {
    const query = String(req.query.q || '').slice(0, MAX_QUERY_LENGTH);
    const filters = {
      wineTypes: toList(req.query.wineTypes).map(String),
      wineCategories: toList(req.query.wineCategories).map(String),
      wineFamilies: toList(req.query.wineFamilies)
        .map((id) => Number.parseInt(id, 10))
        .filter(Number.isFinite),
      minYear: toYear(req.query.minYear),
      maxYear: toYear(req.query.maxYear),
      favorites: req.query.favorites === 'true',
      outsideBoxes: req.query.outsideBoxes === 'true',
    };
    try {
      const { semanticError, ...result } = await searchWines(
        db,
        semanticSearch,
        { query, filters },
      );
      if (semanticError) {
        logger.error(`Semantic search failed: ${semanticError}`);
      }
      res.status(200).json(result);
    } catch (error) {
      logger.error(error.stack);
      res.status(500).json({ message: 'Search failed' });
    }
  });
  return router;
}

export default searchRoutes;
