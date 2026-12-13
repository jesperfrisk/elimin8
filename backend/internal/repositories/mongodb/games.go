package mongodb

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"time"

	"github.com/jesperfrisk/elimin8/backend/internal/models"
	"github.com/jesperfrisk/elimin8/backend/internal/services"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type GameRepository struct{ games, access, sessions *mongo.Collection }

func NewGameRepository(db *mongo.Database) *GameRepository {
	return &GameRepository{games: db.Collection("games"), access: db.Collection("game_access"), sessions: db.Collection("player_sessions")}
}

func (r *GameRepository) EnsureIndexes(ctx context.Context) error {
	_, err := r.games.Indexes().CreateOne(ctx, mongo.IndexModel{Keys: bson.D{{Key: "invitationCode", Value: 1}}, Options: options.Index().SetUnique(true)})
	if err != nil {
		return err
	}
	_, err = r.access.Indexes().CreateOne(ctx, mongo.IndexModel{Keys: bson.D{{Key: "expiresAt", Value: 1}}, Options: options.Index().SetExpireAfterSeconds(0)})
	if err != nil {
		return err
	}
	return r.ensurePlayerSessionIndexes(ctx)
}

func mapError(err error) error {
	if errors.Is(err, mongo.ErrNoDocuments) {
		return services.ErrNotFound
	}
	if mongo.IsDuplicateKeyError(err) {
		return services.ErrConflict
	}
	return err
}

func (r *GameRepository) Insert(ctx context.Context, g *models.Game) error {
	_, err := r.games.InsertOne(ctx, g)
	return mapError(err)
}

func (r *GameRepository) Get(ctx context.Context, id string) (*models.Game, error) {
	var g models.Game
	err := r.games.FindOne(ctx, bson.M{"_id": id}).Decode(&g)
	return &g, mapError(err)
}

func (r *GameRepository) ByCode(ctx context.Context, code string) (*models.Game, error) {
	var g models.Game
	err := r.games.FindOne(ctx, bson.M{"invitationCode": code}).Decode(&g)
	return &g, mapError(err)
}

// gameFieldNames lists every top-level BSON field of models.Game, so Save can
// remove the optional ones the service has cleared.
var gameFieldNames = func() []string {
	t := reflect.TypeOf(models.Game{})
	names := make([]string, 0, t.NumField())
	for i := 0; i < t.NumField(); i++ {
		name, _, _ := strings.Cut(t.Field(i).Tag.Get("bson"), ",")
		if name != "" && name != "-" {
			names = append(names, name)
		}
	}
	return names
}()

// saveUpdate builds the single-document update for Save. Optional fields use
// BSON omitempty, so a cleared value is absent from the marshaled document and
// a bare $set would leave the old value stored. Every top-level field that is
// absent therefore gets an explicit $unset in the same atomic update.
func saveUpdate(g *models.Game) (bson.M, error) {
	data, err := bson.Marshal(g)
	if err != nil {
		return nil, err
	}
	// Leave room under MongoDB's 16 MiB document limit for future metadata.
	if len(data) > 12*1024*1024 {
		return nil, services.ErrInvalid
	}
	var fields bson.M
	if err = bson.Unmarshal(data, &fields); err != nil {
		return nil, err
	}
	// _id is immutable and publishedRevision belongs to the outbox (see
	// Published), so neither is ever written or removed here.
	delete(fields, "_id")
	delete(fields, "publishedRevision")
	update := bson.M{"$set": fields}
	unset := bson.M{}
	for _, name := range gameFieldNames {
		if name == "_id" || name == "publishedRevision" {
			continue
		}
		if _, ok := fields[name]; !ok {
			unset[name] = ""
		}
	}
	if len(unset) > 0 {
		update["$unset"] = unset
	}
	return update, nil
}

func (r *GameRepository) Save(ctx context.Context, g *models.Game, previous int64) error {
	update, err := saveUpdate(g)
	if err != nil {
		return err
	}
	result, err := r.games.UpdateOne(ctx, bson.M{"_id": g.ID, "revision": previous}, update)
	if err != nil {
		return mapError(err)
	}
	if result.MatchedCount == 0 {
		return services.ErrConflict
	}
	return nil
}

func (r *GameRepository) PutAccess(ctx context.Context, a models.Access) error {
	_, err := r.access.InsertOne(ctx, a)
	return mapError(err)
}
func (r *GameRepository) GetAccess(ctx context.Context, hash string) (models.Access, error) {
	var a models.Access
	err := r.access.FindOne(ctx, bson.M{"_id": hash}).Decode(&a)
	return a, mapError(err)
}

// Revision and publishedRevision form a coalescing outbox in the same document
// as the state change. Events invalidate views; intermediate events may coalesce.
func (r *GameRepository) Pending(ctx context.Context) ([]models.Game, error) {
	cursor, err := r.games.Find(ctx, bson.M{"$expr": bson.M{"$gt": bson.A{"$revision", "$publishedRevision"}}}, options.Find().SetLimit(100))
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)
	var games []models.Game
	err = cursor.All(ctx, &games)
	return games, err
}

func (r *GameRepository) DueTimers(ctx context.Context, now time.Time) ([]string, error) {
	cursor, err := r.games.Find(ctx, bson.M{"status": "active", "$or": bson.A{bson.M{"timer.endsAt": bson.M{"$lte": now}}, bson.M{"rounds.endsAt": bson.M{"$lte": now}}, bson.M{"roulette.nextDueAt": bson.M{"$lte": now}}}}, options.Find().SetProjection(bson.M{"_id": 1}).SetLimit(100))
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)
	var games []struct {
		ID string `bson:"_id"`
	}
	if err = cursor.All(ctx, &games); err != nil {
		return nil, err
	}
	ids := make([]string, len(games))
	for i, g := range games {
		ids[i] = g.ID
	}
	return ids, nil
}

func (r *GameRepository) Published(ctx context.Context, id string, revision int64) error {
	_, err := r.games.UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$max": bson.M{"publishedRevision": revision}})
	return err
}
