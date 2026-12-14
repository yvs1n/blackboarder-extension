import { getSiteRecipes, normalizeRecipeOrigin } from './recipes';
import { executeRecipeHttp } from './recipeRunner';
import { getRegisteredAdapters, registerAdapter, unregisterAdapter } from './registry';
import type { LmsAdapter, SiteRecipe } from './types';

export const RECIPE_ADAPTER_PREFIX = 'recipe:';

export function createRecipeAdapter(recipe: SiteRecipe): LmsAdapter {
  return {
    id: `${RECIPE_ADAPTER_PREFIX}${recipe.host}`,
    name: recipe.name || recipe.host,
    supportsBackgroundHttp: recipe.kind !== 'dom',
    defaultLandingPath: '/',
    detect(origin: string, url?: string): boolean {
      const target = origin || url || '';
      return normalizeRecipeOrigin(target) === recipe.host;
    },
    scanHttp(ctx) {
      return executeRecipeHttp(recipe, ctx);
    }
  };
}

/**
 * Loads all user-confirmed custom portal recipes from storage and syncs them into
 * the runtime LmsAdapter registry ahead of default Blackboard detection.
 */
export async function syncLoadedRecipesToRegistry(explicitRecipes?: SiteRecipe[]): Promise<SiteRecipe[]> {
  const recipes = explicitRecipes ?? (await getSiteRecipes().catch(() => [] as SiteRecipe[]));
  for (const existing of getRegisteredAdapters()) {
    if (String(existing.id).startsWith(RECIPE_ADAPTER_PREFIX)) {
      unregisterAdapter(existing.id);
    }
  }
  for (const recipe of recipes) {
    registerAdapter(createRecipeAdapter(recipe));
  }
  return recipes;
}
