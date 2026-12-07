import express from 'express';
import config from '../../../config/index.js';
import logger from '../utils/logger.js';

const MAX_QUERY_LENGTH = 200;

/**
 * GET /search?q=… returns the wines closest in meaning to the query:
 * { results: [{ wineId, score }] }, best first. 503 when semantic search
 * is off, the client then keeps its text search only.
 */
function searchRoutes(search) {
  const router = express.Router();
  router.get(config.ROUTES.SEARCH, async (req, res) => {
    if (!search) {
      return res.status(503).json({ message: 'Semantic search is off' });
    }
    const query = String(req.query.q || '')
      .trim()
      .slice(0, MAX_QUERY_LENGTH);
    if (!query) {
      return res.status(200).json({ results: [] });
    }
    try {
      const results = await search(query);
      res.status(200).json({ results });
    } catch (error) {
      logger.error(error.stack);
      res.status(500).json({ message: 'Semantic search failed' });
    }
  });
  return router;
}

export default searchRoutes;
