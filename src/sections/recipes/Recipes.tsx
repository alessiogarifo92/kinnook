import { Frame, PrimaryButton } from '../../app/Frame.tsx'
import { NotFound } from '../../app/NotFound.tsx'
import { Link, navigate } from '../../app/router.tsx'
import { NewRecipe } from './NewRecipe.tsx'
import { RecipePage } from './RecipePage.tsx'
import { recipePath, servingsText, useRecipes } from './recipes.ts'
import { Waiting } from './Waiting.tsx'
import './recipes.css'

/** Pages under /ricette: all the recipes, `/nuova`, and `/<id>` with its own sub-pages. */
export function Recipes({ segments }: { segments: string[] }) {
  const [first, page, ...rest] = segments

  if (first === undefined) return <List />
  if (first === 'nuova' && page === undefined) return <NewRecipe />
  // The form has its own key, so that the recipe is read again when it opens, and once it is saved.
  if (rest.length === 0) return <RecipePage key={`${first} ${page === 'modifica'}`} id={first} page={page} />
  return <NotFound />
}

function List() {
  const { data, error, reload } = useRecipes()
  if (!data) return <Waiting title="Ricette" error={error} reload={reload} />

  const recipes = data.toSorted((a, b) => a.title.localeCompare(b.title, 'it'))
  return (
    <Frame title="Ricette" primary={<PrimaryButton onClick={() => navigate('/ricette/nuova')}>Aggiungi ricetta</PrimaryButton>}>
      {recipes.length === 0 ? (
        <>
          <h2>Nessuna ricetta</h2>
          <p>Aggiungi la prima: la vedrà tutta la famiglia.</p>
        </>
      ) : (
        <>
          <h2>Di famiglia</h2>
          <ul className="rows recipe-rows">
            {recipes.map(({ id, title, servings }) => (
              <li key={id}>
                <Link className="row" href={recipePath(id)}>
                  <span className="row-label">{title}</span>
                  {servings !== null && <small>{servingsText(servings)}</small>}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Frame>
  )
}
