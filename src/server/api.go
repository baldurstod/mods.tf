package main

import (
	"errors"
	"fmt"
	"log"
	"regexp"
	"runtime/debug"

	"github.com/gin-contrib/sessions"
	"github.com/gin-gonic/gin"

	govpkwriter "github.com/baldurstod/go-vpk-writer"
)

type ApiRequest struct {
	Action  string         `json:"action" binding:"required"`
	Version int            `json:"version" binding:"required"`
	Params  map[string]any `json:"params"`
}

func apiHandler(c *gin.Context) {
	var request ApiRequest
	var err error

	if err = c.ShouldBindJSON(&request); err != nil {
		logRequest(c, err)
		jsonError(c, CreateApiError(BadRequestError))
		return
	}

	defer func() {
		if err := recover(); err != nil {
			jsonError(c, CreateApiError(UnexpectedError))
			log.Println(err, string(debug.Stack()))
		}
	}()

	session := initSession(c)

	var apiError apiError
	switch request.Action {
	case "get-vpk":
		apiError = apiGetVpk(c, session, request.Params)
	default:
		apiError = CreateApiError(NotFoundError)
	}

	if err := session.Save(); err != nil {
		logRequest(c, fmt.Errorf("error while saving session: %w", err))
	}

	if apiError != nil {
		jsonError(c, apiError)
	}
}

func initSession(c *gin.Context) sessions.Session {
	session := getSession(c)
	return session
}

func apiGetVpk(c *gin.Context, s sessions.Session, params map[string]any) apiError {
	var workshopIdF float64
	var workshopId uint64
	var workshopStyleF float64
	var workshopStyle int
	var replacementIdF float64
	var replacementId uint64
	var replacementStyleF float64
	var replacementStyle int
	var classes []any
	//var file string
	//var filename string
	//var title string
	var ok bool

	if workshopIdF, ok = params["workshop_id"].(float64); !ok {
		logRequest(c, errors.New("workshop_id ko"))
		return CreateApiError(InvalidParams)
	}
	workshopId = uint64(workshopIdF)

	if workshopStyleF, ok = params["workshop_style"].(float64); !ok {
		logRequest(c, errors.New("workshop_style ko"))
		return CreateApiError(InvalidParams)
	}
	workshopStyle = int(workshopStyleF)

	if replacementIdF, ok = params["replacement_id"].(float64); !ok {
		logRequest(c, errors.New("replacement_id ko"))
		return CreateApiError(InvalidParams)
	}
	replacementId = uint64(replacementIdF)

	if replacementStyleF, ok = params["replacement_style"].(float64); !ok {
		logRequest(c, errors.New("replacement_style ko"))
		return CreateApiError(InvalidParams)
	}
	replacementStyle = int(replacementStyleF)

	if classes, ok = params["classes"].([]any); !ok {
		logRequest(c, errors.New("classes ko"))
		return CreateApiError(InvalidParams)
	}
	replacementStyle = int(replacementStyleF)

	workshopItem, err := getWorkshopItemMetadatas(workshopId, workshopStyle)
	if err != nil {
		logRequest(c, fmt.Errorf("unable to find workshop metadatas %d %d %w", workshopId, workshopStyle, err))
		return CreateApiError(UnexpectedError)
	}

	gameModels := map[string][2]string{}
	workshopModels := map[string][2]string{}

	vpk := govpkwriter.NewVpk()

	materials, err := getWorkshopMaterial(workshopId, workshopStyle)
	if err != nil {
		logRequest(c, fmt.Errorf("unable to find workshop materials %d %d %w", workshopId, workshopStyle, err))
		return CreateApiError(UnexpectedError)
	}

	for _, c := range classes {
		class, ok := c.(string)
		if !ok {
			continue
		}
		red, blu, err := getModels(SourceGame, replacementId, int(replacementStyle), class)
		if err == nil {
			gameModels[class] = [2]string{red, blu}
		}

		red, blu = workshopItem.getModel(class)
		workshopModels[class] = [2]string{red, blu}

		log.Println(red, blu, err)
	}

	fileCount := 0

	addVpkFile := func(gameModel string, workshopModel string) {
		data, err := getModel(workshopItem.creator, workshopItem.id, workshopItem.style, workshopModel)
		if err == nil {
			vpk.SetFile(gameModel, data)
			fileCount++
		}
	}

	for _, mat := range materials {
		addVpkFile(mat, mat)
	}

	for _, c := range classes {
		class, ok := c.(string)
		if !ok {
			continue
		}

		gameModels := gameModels[class]
		workshopModels := workshopModels[class]

		addVpkFile(gameModels[0], workshopModels[0])
		addVpkFile(re.ReplaceAllLiteralString(gameModels[0], "vvd"), re.ReplaceAllLiteralString(workshopModels[0], "vvd"))
		addVpkFile(re.ReplaceAllLiteralString(gameModels[0], "dx90.vtx"), re.ReplaceAllLiteralString(workshopModels[0], "dx90.vtx"))
	}

	if fileCount == 0 {
		jsonError(c, CreateApiError(UnexpectedError))
	}

	buf, err := vpk.ToBytes()
	if err != nil {
		jsonError(c, CreateApiError(UnexpectedError))
	}

	log.Println(workshopId, workshopStyle, replacementId, replacementStyle, classes, gameModels, workshopModels)

	jsonSuccess(c, map[string]any{"vpk": buf})
	return nil
}

var re = regexp.MustCompile(`mdl$`)
