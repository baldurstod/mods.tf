package main

import (
	"errors"
	"fmt"
	"log"
	"runtime/debug"

	"github.com/gin-contrib/sessions"
	"github.com/gin-gonic/gin"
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
	var workshopId int64
	var workshopStyleF float64
	var workshopStyle int
	var replacementIdF float64
	var replacementId int64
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
	workshopId = int64(workshopIdF)

	if workshopStyleF, ok = params["workshop_style"].(float64); !ok {
		logRequest(c, errors.New("workshop_style ko"))
		return CreateApiError(InvalidParams)
	}
	workshopStyle = int(workshopStyleF)

	if replacementIdF, ok = params["replacement_id"].(float64); !ok {
		logRequest(c, errors.New("replacement_id ko"))
		return CreateApiError(InvalidParams)
	}
	replacementId = int64(replacementIdF)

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

	replacementModels := map[string][2]string{}
	workshopModels := map[string][2]string{}
	for _, c := range classes {
		class, ok := c.(string)
		if !ok {
			continue
		}
		red, blu, err := getModels(SourceGame, replacementId, int(replacementStyle), class)
		if err == nil {
			replacementModels[class] = [2]string{red, blu}
		}

		red, blu = workshopItem.getModel(class)
		workshopModels[class] = [2]string{red, blu}

		log.Println(red, blu, err)
	}

	log.Print(workshopId, workshopStyle, replacementId, replacementStyle, classes, replacementModels, workshopModels)

	jsonSuccess(c, map[string]any{})
	return nil
}
