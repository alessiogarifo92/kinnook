import { Frame, PrimaryButton, QuietButton, SecondaryButton } from '../../app/Frame.tsx'
import { NotFound } from '../../app/NotFound.tsx'
import { navigate } from '../../app/router.tsx'
import { useMe } from '../../app/session.tsx'
import { useAction } from '../../app/useAction.ts'
import { useApi } from '../../app/useApi.ts'
import { useChange } from '../../app/useChange.ts'
import { apiDelete } from '../../lib/api.ts'
import { RecipeForm } from './RecipeForm.tsx'
import { recipePath, type Recipe } from './recipes.ts'
import { ToList } from './ToList.tsx'
import { Waiting } from './Waiting.tsx'

/** A recipe. Sub-pages: `/modifica`, `/elimina`, and `/spesa` to add its ingredients to the shopping list. */
export function RecipePage({ id, page }: { id: string; page: string | undefined }) {
  const { data: recipe, error, reload } = useApi<Recipe>(`/recipes/${id}`)
  if (!recipe) return <Waiting title="Ricetta" back="/ricette" error={error} reload={reload} />

  if (page === undefined) return <Details recipe={recipe} />
  if (page === 'modifica') return <Change recipe={recipe} />
  if (page === 'elimina') return <Delete recipe={recipe} />
  if (page === 'spesa' && recipe.ingredients.length > 0) return <ToList recipe={recipe} />
  return <NotFound />
}

type Props = { recipe: Recipe }

function Details({ recipe }: Props) {
  const { title, servings, ingredients, steps } = recipe
  const path = recipePath(recipe.id)
  const change = () => navigate(`${path}/modifica`)
  const canShop = ingredients.length > 0
  return (
    <Frame
      title={title}
      back="/ricette"
      primary={
        canShop ? (
          <PrimaryButton onClick={() => navigate(`${path}/spesa`)}>Aggiungi alla spesa</PrimaryButton>
        ) : (
          <PrimaryButton onClick={change}>Modifica</PrimaryButton>
        )
      }
    >
      {canShop && (
        <>
          <h2>{servings === null ? 'Ingredienti' : `Ingredienti per ${servings}`}</h2>
          <ul className="rows recipe-rows">
            {ingredients.map(({ name, qty }, i) => (
              <li key={i} className="row">
                <span className="row-label">{name}</span>
                {qty && <small>{qty}</small>}
              </li>
            ))}
          </ul>
        </>
      )}
      {!canShop && servings !== null && <p>Per {servings}.</p>}
      {steps && (
        <>
          <h2>Come si fa</h2>
          <div className="recipe-steps">
            {steps.split('\n').filter((line) => line.trim()).map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        </>
      )}
      <div className="actions">
        {canShop && <SecondaryButton onClick={change}>Modifica</SecondaryButton>}
        <QuietButton onClick={() => navigate(`${path}/elimina`)}>Elimina</QuietButton>
      </div>
    </Frame>
  )
}

function Change({ recipe: opened }: Props) {
  const { current: recipe, warning, save } = useChange(opened, `/recipes/${opened.id}`)
  const path = recipePath(recipe.id)
  return (
    <RecipeForm
      key={recipe.version}
      warning={warning}
      title="Modifica ricetta"
      back={path}
      initial={recipe}
      onSave={async (body) => {
        await save(body)
        navigate(path, { replace: true })
      }}
    />
  )
}

function Delete({ recipe }: Props) {
  const { family } = useMe()
  const { busy, error, run } = useAction()
  const remove = () =>
    void run(async () => {
      await apiDelete(`/recipes/${recipe.id}`, family.id)
      navigate('/ricette', { replace: true })
    })

  return (
    <Frame
      title="Elimina ricetta"
      back={recipePath(recipe.id)}
      error={error}
      primary={
        <PrimaryButton busy={busy} onClick={remove}>
          Sì, elimina
        </PrimaryButton>
      }
    >
      <h2>Eliminare “{recipe.title}”?</h2>
      <p>Sparisce dalle ricette di tutta la famiglia. Quello che è già nella spesa resta.</p>
    </Frame>
  )
}
